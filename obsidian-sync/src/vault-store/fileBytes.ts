import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';

import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';

export function hashBytes(data: Uint8Array): string {
    return createHash('sha256').update(data).digest('hex');
}

export function assertByteHash(data: Uint8Array, expected: string): void {
    const currentHash = hashBytes(data);

    if (currentHash !== expected) {
        throw new CommandError('conflict', 'File changed; read it again before retrying', { currentHash });
    }
}

/** Bounded allocation, also if a file grows after stat. */
export async function readFileBytes(path: string, execution: CommandExecution, maxBytes = MAX_FILE_BYTES): Promise<Buffer> {
    const handle = await open(path, 'r');
    const chunks: Buffer[] = [];
    let size = 0;

    try {
        for (;;) {
            await execution.checkpoint();
            const chunkSize = Math.min(65536, maxBytes - size + 1);

            const chunk = Buffer.alloc(chunkSize);
            const { bytesRead } = await handle.read(chunk);

            if (bytesRead === 0) {
                return Buffer.concat(chunks, size);
            }

            size += bytesRead;
            if (size > maxBytes) {
                throw new CommandError('file_too_large', `File exceeds ${maxBytes} bytes`);
            }

            const readBytes = chunk.subarray(0, bytesRead);

            chunks.push(readBytes);
        }
    } finally {
        await handle.close();
    }
}
