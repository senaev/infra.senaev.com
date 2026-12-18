import {
    link, lstat, rm,
} from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';

import { createCommandAdapter } from 'senaev-utils/src/toolServer/createCommandAdapter';
import { readChatGptFile } from 'senaev-utils/src/toolServer/readChatGptFile';
import { requiredNonEmptyString } from 'senaev-utils/src/toolServer/toolArguments';
import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { downloadChatGptFile } from 'senaev-utils/src/files/downloadChatGptFile';
import { withExclusiveFileWrite } from 'senaev-utils/src/files/withExclusiveFileWrite';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';
import { isNotFoundError } from 'senaev-utils/src/utils/Error/isNotFoundError/isNotFoundError';
import { isAlreadyExistsError } from 'senaev-utils/src/utils/Error/isAlreadyExistsError/isAlreadyExistsError';

import { MAX_FILE_BYTES, prepareNewVaultFile } from '../access/vaultFiles';
import { normalizeVaultPath } from '../access/vaultAccess';
import { readVaultToolArguments } from '../toolArguments';
import type { VaultToolsConfig } from '../vaultToolsConfig';

const DOWNLOAD_TIMEOUT_MS: Milliseconds = 60_000;

function parse(input: unknown) {
    const args = readVaultToolArguments(input, 'upload');
    const file = readChatGptFile(args.file);
    const rawPath = requiredNonEmptyString(args, 'path');

    return {
        path: normalizeVaultPath(rawPath, 'path'),
        ...file,
    };
}

type Input = ReturnType<typeof parse>;

async function upload(config: VaultToolsConfig, input: Input, execution: CommandExecution) {
    const absolute = await prepareNewVaultFile(config, input.path, execution);

    return withExclusiveFileWrite({
        path: absolute,
        execution,
        run: async () => {
            const existing = await lstat(absolute).catch((error: unknown) => {
                if (isNotFoundError(error)) {
                    return null;
                }

                throw error;
            });

            if (existing !== null) {
                throw new CommandError('already_exists', 'Destination exists; upload to a different path');
            }

            const targetDirectory = dirname(absolute);

            const temporary = join(targetDirectory, `.upload-${randomUUID()}.tmp`);

            try {
                const result = await downloadChatGptFile({
                    url: input.downloadUrl,
                    target: temporary,
                    execution,
                    maxBytes: MAX_FILE_BYTES,
                    timeoutMs: DOWNLOAD_TIMEOUT_MS,
                });

                execution.throwIfAborted();
                await link(temporary, absolute);
                execution.updateChangedFilesList(input.path);

                return {
                    path: input.path,
                    ...result,
                };
            } catch (error) {
                if (isAlreadyExistsError(error)) {
                    throw new CommandError('already_exists', 'Destination exists; upload to a different path');
                }

                throw error;
            } finally {
                await rm(temporary, { force: true });
            }
        },
    });
}

export const uploadTool = createCommandAdapter(parse, upload);
