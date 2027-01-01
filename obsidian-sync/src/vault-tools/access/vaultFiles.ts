import { extname } from 'node:path';

import { CommandError } from 'senaev-utils/src/commands/CommandError';
import { decodeTextFile } from 'senaev-utils/src/files/readTextFile';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';

import type { VaultToolsConfig } from '../vaultToolsConfig';

import { isVisibleFile } from './vaultAccess';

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

/** Fails with `binary_file` for a file type that the tools do not read or edit as text. */
export function assertTextFileType(path: string): void {
    const fileExtension = extname(path).toLowerCase();

    if (!TEXT_EXTENSIONS.has(fileExtension)) {
        throw new CommandError('binary_file', 'This file type is not supported for text reading or editing');
    }
}

/**
 * Decodes a vault text file with the checks of `decodeTextFile`. Edits use
 * `MAX_EDITABLE_TEXT_FILE_BYTES`. Reading and moving a note allow up to `MAX_FILE_BYTES`.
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
