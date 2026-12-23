import { join } from 'node:path';

import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import { withExclusiveFileWrite } from 'senaev-utils/src/files/withExclusiveFileWrite';
import { isAlreadyExistsError } from 'senaev-utils/src/utils/Error/isAlreadyExistsError/isAlreadyExistsError';
import { createFileIfNotExists, replaceFileAtomically } from 'senaev-utils/src/utils/fs/atomicFileWrite/atomicFileWrite';

import {
    hashBytes, prepareNewVaultFile, resolveExistingFile,
} from '../access/vaultFiles';
import { readDownloadFile } from '../access/readDownloadBytes';
import type { VaultToolsConfig } from '../vaultToolsConfig';

import { packSqliteImage } from './sqliteFileFormat';

type PublishSqliteOptions = {
    config: VaultToolsConfig;
    path: string;
    /** The hash that the saved file must still have; null creates the file, which must not exist. */
    expectedHash: string | null;
    bytes: Uint8Array;
    execution: CommandExecution;
};

async function createDatabase({
    config, path, bytes, execution,
}: PublishSqliteOptions) {
    const absolutePath = await prepareNewVaultFile(config, path, execution);
    const created = createFileIfNotExists({
        absolutePath,
        content: bytes,
        signal: execution.signal,
    });

    await created.catch((error: unknown) => {
        execution.throwIfAborted();
        if (isAlreadyExistsError(error)) {
            throw new CommandError('already_exists', `"${path}" already exists; pass its expectedHash to change it`);
        }

        throw error;
    });
}

/** Rereads the hash right before the atomic swap, so a newer version is never overwritten. */
async function replaceDatabase({
    config, path, expectedHash, bytes, execution,
}: PublishSqliteOptions) {
    const absolutePath = await resolveExistingFile(config, path, execution);
    const fresh = await readDownloadFile(config, path, execution, {
        offset: 0,
        length: 0,
    });

    if (fresh.hash !== expectedHash) {
        throw new CommandError('conflict', 'Database changed; read it again before retrying', {
            currentHash: fresh.hash,
            hash: fresh.hash,
        });
    }

    execution.throwIfAborted();
    await replaceFileAtomically({
        absolutePath,
        content: bytes,
        signal: execution.signal,
    });
}

/**
 * Saves a database image under the exclusive lock of its file, as a new file or over the known
 * version. A .sqlite.gz file is compressed; the returned hash and size are those of the file.
 */
export async function publishSqlite({ image, ...target }: Omit<PublishSqliteOptions, 'bytes'> & { image: Uint8Array }) {
    const {
        config, path, expectedHash, execution,
    } = target;

    if (image.byteLength > MAX_FILE_BYTES) {
        // A larger database could no longer be read back by the SQLite tool.
        throw new CommandError('file_too_large', `The database exceeds ${MAX_FILE_BYTES} bytes; nothing was saved`);
    }

    const bytes = await packSqliteImage(path, image);
    const options = {
        ...target,
        bytes,
    };
    const lockPath = join(config.root, path);

    return await withExclusiveFileWrite({
        path: lockPath,
        execution,
        run: async () => {
            await (expectedHash === null ? createDatabase(options) : replaceDatabase(options));
            execution.updateChangedFilesList(path);

            return {
                hash: hashBytes(bytes),
                size: bytes.byteLength,
            };
        },
    });
}
