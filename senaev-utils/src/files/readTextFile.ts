import { readFile, stat } from 'node:fs/promises';

import type { CommandExecution } from '../commands/CommandExecution';
import { CommandError } from '../commands/CommandError';
import type { AbsolutePath } from '../types/Path/AbsolutePath';
import type { Bytes } from '../types/Bytes/Bytes';

/** The largest text file that the tools edit. */
export const MAX_TEXT_FILE_BYTES: Bytes = 5 * 1024 * 1024;

/** Default size limit for reading files. */
export const MAX_FILE_BYTES: Bytes = 25 * 1024 * 1024;

/**
 * Decodes the bytes of a text file, or fails when they are not one: larger than `maxBytes`, not
 * valid UTF-8, or with a NUL byte (a binary file). A lossy decode would turn invalid bytes into
 * `�`, and writing the text back would damage the rest of the file. A BOM, control characters
 * and line endings are kept as they are.
 */
export function decodeTextFile(data: Uint8Array, maxBytes: Bytes): string {
    if (data.byteLength > maxBytes) {
        throw new CommandError('file_too_large', `The text file is larger than ${maxBytes / 1024 / 1024} MB`);
    }

    let text: string;

    try {
        text = new TextDecoder('utf-8', {
            fatal: true,
            ignoreBOM: true,
        }).decode(data);
    } catch {
        throw new CommandError('invalid_text_encoding', 'The text file is not valid UTF-8');
    }

    if (text.includes('\0')) {
        throw new CommandError('binary_file', 'The file is binary, not text');
    }

    return text;
}

/**
 * Fails like `decodeTextFile` would on reading `text` back: over `MAX_TEXT_FILE_BYTES`, with a NUL
 * character, or with a lone surrogate, which UTF-8 cannot encode. Check new content with it before
 * writing, so the write never leaves a file that the tools cannot read as text.
 */
export function assertWritableText(text: string): void {
    if (Buffer.byteLength(text) > MAX_TEXT_FILE_BYTES) {
        throw new CommandError('file_too_large', `The text file would be larger than ${MAX_TEXT_FILE_BYTES / 1024 / 1024} MB`);
    }

    if (!text.isWellFormed()) {
        throw new CommandError('invalid_text_encoding', 'The new text has a lone surrogate, which UTF-8 cannot encode');
    }

    if (text.includes('\0')) {
        throw new CommandError('binary_file', 'The new text has a NUL character, which would make the file binary');
    }
}

/** Reads a text file with the checks of `decodeTextFile` and a default size limit of 25 MiB. */
export async function readTextFile({
    path, execution, maxBytes = MAX_FILE_BYTES,
}: {
    path: AbsolutePath;
    execution: CommandExecution;
    maxBytes?: Bytes;
}): Promise<string> {
    await execution.checkpoint();
    try {
        // Checked before the read, so a huge file is not loaded into memory.
        const { size } = await stat(path);

        if (size > maxBytes) {
            throw new CommandError('file_too_large', `The text file is larger than ${maxBytes / 1024 / 1024} MB`);
        }

        execution.throwIfAborted();
        const data = await readFile(path, { signal: execution.signal });

        execution.throwIfAborted();

        return decodeTextFile(data, maxBytes);
    } catch (error) {
        execution.throwIfAborted();
        throw error;
    }
}
