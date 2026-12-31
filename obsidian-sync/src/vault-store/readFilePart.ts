import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';

import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import type { AbsolutePath } from 'senaev-utils/src/types/Path/AbsolutePath';

const CHUNK_BYTES: Bytes = 64 * 1024;

export type FilePart = {
    bytes: Buffer;
    /** The size of the whole file. */
    size: Bytes;
    /** The hash of the whole file. */
    hash: string;
};

/**
 * Reads the whole file to hash it, but keeps only the asked part in memory. Fails with `conflict`
 * when the file changes meanwhile.
 */
export async function readFilePart({
    absolutePath, offset, length, maxBytes, execution,
}: {
    absolutePath: AbsolutePath;
    offset: Bytes;
    length: Bytes;
    /** The largest whole file to read. */
    maxBytes: Bytes;
    execution: CommandExecution;
}): Promise<FilePart> {
    const handle = await open(absolutePath, constants.O_RDONLY | constants.O_NONBLOCK);

    try {
        const initial = await handle.stat({ bigint: true });

        if (!initial.isFile()) {
            throw new CommandError('forbidden_path', 'Downloads require a regular file');
        }

        if (initial.size > BigInt(maxBytes)) {
            throw new CommandError('file_too_large', `File exceeds ${maxBytes} byte read limit`);
        }

        const chunks: Buffer[] = [];
        const digest = createHash('sha256');
        const chunk = Buffer.alloc(CHUNK_BYTES);
        let size = 0;

        for (;;) {
            await execution.checkpoint();
            const readLength = Math.min(chunk.length, maxBytes - size + 1);

            const { bytesRead } = await handle.read(chunk, 0, readLength);

            if (bytesRead === 0) {
                break;
            }

            if (size + bytesRead > maxBytes) {
                throw new CommandError('file_too_large', `File exceeds ${maxBytes} byte read limit`);
            }

            const readBytes = chunk.subarray(0, bytesRead);

            digest.update(readBytes);
            const from = Math.max(0, offset - size);
            const to = Math.min(bytesRead, offset + length - size);

            if (to > from) {
                const capturedSlice = chunk.subarray(from, to);
                const capturedBytes = Buffer.from(capturedSlice);

                chunks.push(capturedBytes);
            }

            size += bytesRead;
        }

        const final = await handle.stat({ bigint: true });

        if (initial.size !== final.size || initial.mtimeNs !== final.mtimeNs || initial.ctimeNs !== final.ctimeNs) {
            throw new CommandError('conflict', 'File changed during download; request fresh metadata', {
                reason: 'version_changed',
                retryable: false,
            });
        }

        execution.throwIfAborted();

        return {
            bytes: Buffer.concat(chunks),
            size,
            hash: digest.digest('hex'),
        };
    } finally {
        await handle.close();
    }
}
