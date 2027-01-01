import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';

import { CommandError, invalidArguments } from 'senaev-utils/src/commands/CommandError';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';

const COMPRESSED_EXTENSION = '.sqlite.gz';

export const SQLITE_EXTENSIONS = [
    '.sqlite',
    '.sqlite3',
    '.db',
    COMPRESSED_EXTENSION,
];

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

function isCompressed(path: string): boolean {
    return path.toLowerCase().endsWith(COMPRESSED_EXTENSION);
}

/** The content to save at `path` for a database image. */
export async function packSqliteImage(path: string, image: Uint8Array): Promise<Uint8Array> {
    if (isCompressed(path)) {
        return await gzipAsync(image);
    }

    return image;
}

/** The database image in the content of the file at `path`. */
export async function unpackSqliteImage({
    path, content, maxImageBytes,
}: {
    path: string;
    content: Uint8Array;
    maxImageBytes: Bytes;
}): Promise<Uint8Array> {
    if (!isCompressed(path)) {
        return content;
    }

    try {
        return await gunzipAsync(content, { maxOutputLength: maxImageBytes });
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') {
            throw new CommandError('file_too_large', `${path} exceeds the limit of ${maxImageBytes} bytes when unpacked`);
        }

        throw invalidArguments(`${path} is not a valid gzip file`);
    }
}
