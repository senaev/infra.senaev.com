import { createCommandAdapter } from 'senaev-utils/src/toolServer/createCommandAdapter';
import { requiredNonEmptyString } from 'senaev-utils/src/toolServer/toolArguments';
import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { isCommandErrorWithCode } from 'senaev-utils/src/commands/isCommandErrorWithCode';
import { downloadChatGptFile } from 'senaev-utils/src/files/downloadChatGptFile';
import { MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import { readChatGptFile } from 'senaev-utils/src/toolServer/readChatGptFile';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';

import { hashBytes } from '../../vault-store/fileBytes';
import { assertFilePath } from '../access/vaultFiles';
import { normalizeVaultPath } from '../access/vaultAccess';
import { readVaultToolArguments } from '../toolArguments';
import type { VaultToolsConfig } from '../vaultToolsConfig';

const DOWNLOAD_TIMEOUT_MS: Milliseconds = 60_000;

function parse(input: unknown) {
    const args = readVaultToolArguments(input, 'upload');
    const file = readChatGptFile(args.file);
    const rawPath = requiredNonEmptyString(args, 'path');

    return {
        path: normalizeVaultPath(rawPath),
        ...file,
    };
}

type Input = ReturnType<typeof parse>;

/** Downloads into memory, up to `MAX_FILE_BYTES`. */
async function downloadFile(url: string, execution: CommandExecution): Promise<Buffer> {
    const chunks: Buffer[] = [];
    const { size } = await downloadChatGptFile({
        url,
        execution,
        maxBytes: MAX_FILE_BYTES,
        timeoutMs: DOWNLOAD_TIMEOUT_MS,
        onChunk: (chunk) => {
            chunks.push(chunk);
        },
    });

    return Buffer.concat(chunks, size);
}

/** An early refusal, before the download; the write makes the race-free check. */
async function assertNoFileAt({
    config, path, execution,
}: {
    config: VaultToolsConfig;
    path: RelativePath;
    execution: CommandExecution;
}): Promise<void> {
    try {
        await config.files.stat({
            path,
            execution,
        });
    } catch (error) {
        execution.throwIfAborted();
        if (isCommandErrorWithCode(error, 'not_found')) {
            return;
        }

        throw error;
    }

    throw new CommandError('already_exists', 'Destination exists; upload to a different path');
}

async function upload(config: VaultToolsConfig, input: Input, execution: CommandExecution) {
    assertFilePath(config, input.path);
    await assertNoFileAt({
        config,
        path: input.path,
        execution,
    });
    const content = await downloadFile(input.downloadUrl, execution);

    await config.files.write({
        writes: [
            {
                operation: 'create',
                path: input.path,
                content,
            },
        ],
        execution,
    });

    return {
        path: input.path,
        size: content.byteLength,
        hash: hashBytes(content),
    };
}

export const uploadTool = createCommandAdapter(parse, upload);
