import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import { hashBytes } from '../../vault-store/fileBytes';
import { assertFilePath } from '../access/vaultFiles';
import type { VaultToolsConfig } from '../vaultToolsConfig';

import { packSqliteImage } from './sqliteFileFormat';

/**
 * Saves a database image as a new file or over the known version. A .sqlite.gz file is compressed;
 * the returned hash and size are those of the file.
 */
export async function publishSqlite({
    config, path, expectedHash, image, execution,
}: {
    config: VaultToolsConfig;
    path: RelativePath;
    /** The hash that the saved file must still have; null creates the file, which must not exist. */
    expectedHash: string | null;
    image: Uint8Array;
    execution: CommandExecution;
}) {
    assertFilePath(config, path);

    if (image.byteLength > MAX_FILE_BYTES) {
        // A larger database could no longer be read back by the SQLite tool.
        throw new CommandError('file_too_large', `The database exceeds ${MAX_FILE_BYTES} bytes; nothing was saved`);
    }

    const content = await packSqliteImage(path, image);

    await config.files.write({
        writes: [
            expectedHash === null
                ? {
                    operation: 'create',
                    path,
                    content,
                }
                : {
                    operation: 'replace',
                    path,
                    content,
                    expectedHash,
                },
        ],
        execution,
    });

    return {
        hash: hashBytes(content),
        size: content.byteLength,
    };
}
