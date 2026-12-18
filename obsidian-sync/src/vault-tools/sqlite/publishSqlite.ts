import { join } from 'node:path';

import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { withExclusiveFileWrite } from 'senaev-utils/src/files/withExclusiveFileWrite';
import { replaceFileAtomically } from 'senaev-utils/src/utils/fs/atomicFileWrite/atomicFileWrite';

import {
    resolveExistingFile, hashBytes, MAX_FILE_BYTES,
} from '../access/vaultFiles';
import { readDownloadFile } from '../access/readDownloadBytes';
import type { VaultToolsConfig } from '../vaultToolsConfig';

/** Process-local reservation plus a fresh hash check before the atomic swap. */
export async function publishSqlite({
    config, path, expectedHash, bytes, execution,
}: {
    config: VaultToolsConfig;
    path: string;
    expectedHash: string;
    bytes: Uint8Array;
    execution: CommandExecution;
}) {
    if (bytes.byteLength > MAX_FILE_BYTES) {
        // A larger file could no longer be read back by the SQLite tool.
        throw new CommandError('file_too_large', `Edited database exceeds ${MAX_FILE_BYTES} bytes; nothing was saved`);
    }

    const absolutePath = join(config.root, path);

    return await withExclusiveFileWrite({
        path: absolutePath,
        execution,
        run: async () => {
            const target = await resolveExistingFile(config, path, execution);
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
                absolutePath: target,
                content: bytes,
                signal: execution.signal,
            });
            execution.updateChangedFilesList(path);

            return {
                hash: hashBytes(bytes),
                size: bytes.byteLength,
            };
        },
    });
}
