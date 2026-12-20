import { createHash } from 'node:crypto';
import { open, stat } from 'node:fs/promises';
import { extname } from 'node:path';

import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { CommandError } from 'senaev-utils/src/commands/CommandError';
import { DEFAULT_READ_TEXT_FILE_MAX_BYTES, decodeTextFile } from 'senaev-utils/src/files/readTextFile';
import { assertNoSymlinkOnPath, prepareNewFilePath } from 'senaev-utils/src/files/rootRelativePath';
import { isNotFoundError } from 'senaev-utils/src/utils/Error/isNotFoundError/isNotFoundError';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';

import type { VaultToolsConfig } from '../vaultToolsConfig';

import { isVisibleFile, normalizeVaultPath } from './vaultAccess';

export const MAX_FILE_BYTES = DEFAULT_READ_TEXT_FILE_MAX_BYTES;
const TEXT_EXTENSIONS = new Set([
    '.md',
    '.txt',
    '.csv',
    '.tsv',
    '.json',
    '.yaml',
    '.yml',
    '.xml',
    '.html',
    '.css',
    '.js',
    '.ts',
    '.log',
    '.svg',
    '.ini',
    '.toml',
    '.sql',
    '.sh',
    '.mjs',
    '.cjs',
]);

export function assertFilePath(config: VaultToolsConfig, path: string): void {
    if (!isVisibleFile(config, path)) {
        throw new CommandError('forbidden_path', 'File is excluded from the vault tools');
    }
}

export async function resolveExistingFile(config: VaultToolsConfig, input: string, execution: CommandExecution): Promise<string> {
    const path = normalizeVaultPath(input, 'path');

    assertFilePath(config, path);
    try {
        const absolute = await assertNoSymlinkOnPath({
            root: config.root,
            relativePath: path,
            execution,
        });

        if (!(await stat(absolute)).isFile()) {
            throw new CommandError('not_found', 'Path is not a regular file');
        }

        return absolute;
    } catch (error) {
        execution.throwIfAborted();
        if (isNotFoundError(error)) {
            throw new CommandError('not_found', 'File does not exist');
        }

        throw error;
    }
}

export function prepareNewVaultFile(config: VaultToolsConfig, path: string, execution: CommandExecution): Promise<string> {
    assertFilePath(config, path);

    return prepareNewFilePath({
        root: config.root,
        relativePath: path,
        execution,
    });
}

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

/** Fails with `binary_file` for a file type that the tools do not read or edit as text. */
export function assertTextFileType(path: string): void {
    const fileExtension = extname(path).toLowerCase();

    if (!TEXT_EXTENSIONS.has(fileExtension)) {
        throw new CommandError('binary_file', 'This file type is not supported for text reading or editing');
    }
}

/**
 * Decodes a text file of the vault with the checks of `decodeTextFile`. Edits allow
 * `MAX_TEXT_FILE_BYTES`; reading and moving a note allow up to `MAX_FILE_BYTES`.
 */
export function decodeText({
    path, data, maxBytes,
}: {
    path: string;
    data: Uint8Array;
    maxBytes: Bytes;
}): string {
    assertTextFileType(path);

    return decodeTextFile(data, maxBytes);
}
