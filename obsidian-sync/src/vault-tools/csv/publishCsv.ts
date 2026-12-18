import { join } from 'node:path';

import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { withExclusiveFileWrite } from 'senaev-utils/src/files/withExclusiveFileWrite';
import { createFileIfNotExists, replaceFileAtomically } from 'senaev-utils/src/utils/fs/atomicFileWrite/atomicFileWrite';
import { isAlreadyExistsError } from 'senaev-utils/src/utils/Error/isAlreadyExistsError/isAlreadyExistsError';

import {
    prepareNewVaultFile, resolveExistingFile, hashBytes,
} from '../access/vaultFiles';
import { readDownloadFile } from '../access/readDownloadBytes';
import type { VaultToolsConfig } from '../vaultToolsConfig';

import { readCsvParams } from './readCsvParams';

export type CsvPublication = { path: string; expectedHash: string | null; original: string; csv: string; paramsHash?: string | null };

/** Process-local reservation plus a fresh hash check before atomic publication. */
export function publishCsv(config: VaultToolsConfig, input: CsvPublication, execution: CommandExecution) {
    const absolutePath = join(config.root, input.path);

    return withExclusiveFileWrite({
        path: absolutePath,
        execution,
        run: async () => {
            const target = input.expectedHash === null
                ? await prepareNewVaultFile(config, input.path, execution)
                : await resolveExistingFile(config, input.path, execution);
            const changed = input.expectedHash === null || input.csv !== input.original;

            if (input.expectedHash !== null) {
                const fresh = await readDownloadFile(config, input.path, execution, {
                    offset: 0,
                    length: 0,
                    maxBytes: 10485760,
                });

                if (fresh.hash !== input.expectedHash) {
                    throw new CommandError('conflict', 'CSV changed; read it again before retrying', {
                        currentHash: fresh.hash,
                        hash: fresh.hash,
                    });
                }
            }

            if (input.paramsHash !== undefined && (await readCsvParams(config, input.path, execution)).hash !== input.paramsHash) {
                throw new CommandError('conflict', 'CSV params changed; retry with the current settings');
            }

            execution.throwIfAborted();
            if (changed) {
                try {
                    if (input.expectedHash === null) {
                        await createFileIfNotExists({
                            absolutePath: target,
                            content: input.csv,
                            signal: execution.signal,
                        });
                    } else {
                        await replaceFileAtomically({
                            absolutePath: target,
                            content: input.csv,
                            signal: execution.signal,
                        });
                    }
                } catch (error) {
                    if (isAlreadyExistsError(error)) {
                        throw new CommandError('conflict', 'CSV already exists; read its current hash before editing');
                    }

                    throw error;
                }

                execution.updateChangedFilesList(input.path);
            }

            const csvBytes = Buffer.from(input.csv);

            return {
                changed,
                hash: hashBytes(csvBytes),
                size: Buffer.byteLength(input.csv),
            };
        },
    });
}
