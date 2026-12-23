import { createCommandAdapter } from 'senaev-utils/src/toolServer/createCommandAdapter';
import {
    optionalString, readToolArguments, requiredNonEmptyString,
} from 'senaev-utils/src/toolServer/toolArguments';
import { CommandError, invalidArguments } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { isCommandErrorWithCode } from 'senaev-utils/src/commands/isCommandErrorWithCode';
import { MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import { assertFilePath, hashBytes } from '../access/vaultFiles';
import { normalizeVaultPath } from '../access/vaultAccess';
import { readVaultToolArguments } from '../toolArguments';
import type { VaultToolsConfig } from '../vaultToolsConfig';

/** Only OpenAI-controlled domains; cloud account name prefixes do not prove ownership. */
export function validateDownloadUrl(input: string): URL {
    let url: URL;

    try {
        url = new URL(input);
    } catch {
        throw invalidArguments('Invalid file download URL');
    }

    const host = url.hostname.toLowerCase();
    const allowed = host === 'oaiusercontent.com' || host.endsWith('.oaiusercontent.com');

    const invalidOrigin = url.protocol !== 'https:' || url.username !== '' || url.password !== '';
    const validPort = url.port === '' || url.port === '443';

    if (invalidOrigin || !validPort || !allowed) {
        throw invalidArguments('File download URL must use HTTPS on an approved OpenAI file storage host');
    }

    return url;
}

function parse(input: unknown) {
    const args = readVaultToolArguments(input, 'upload');
    const file = readToolArguments(args.file, [
        'download_url',
        'file_id',
        'mime_type',
        'file_name',
    ]);
    const downloadUrl = requiredNonEmptyString(file, 'download_url', 16384);

    validateDownloadUrl(downloadUrl);

    const rawPath = requiredNonEmptyString(args, 'path');

    return {
        path: normalizeVaultPath(rawPath),
        fileId: requiredNonEmptyString(file, 'file_id', 512),
        downloadUrl,
        mimeType: optionalString(file, 'mime_type', 256),
        fileName: optionalString(file, 'file_name', 1024),
    };
}

type Input = ReturnType<typeof parse>;

/** Downloads into memory, up to `MAX_FILE_BYTES`; redirects must pass the same origin policy. */
async function downloadFile(input: string, execution: CommandExecution): Promise<Buffer> {
    const signal = AbortSignal.any([
        execution.signal,
        AbortSignal.timeout(60000),
    ]);
    let url = validateDownloadUrl(input);
    const chunks: Uint8Array[] = [];
    let size = 0;

    try {
        for (let redirects = 0; redirects <= 3; redirects += 1) {
            const response = await fetch(url, {
                redirect: 'manual',
                signal,
            });

            if ([
                301,
                302,
                303,
                307,
                308,
            ].includes(response.status)) {
                const location = response.headers.get('location');

                await response.body?.cancel();
                if (location === null || redirects === 3) {
                    throw new CommandError('download_failed', 'File download redirect limit reached');
                }

                url = validateDownloadUrl(new URL(location, url).href);
                continue;
            }

            if (!response.ok || response.body === null) {
                await response.body?.cancel();
                throw new CommandError('download_failed', 'File download failed; its temporary URL may have expired');
            }

            const length = response.headers.get('content-length');

            if (length !== null && Number(length) > MAX_FILE_BYTES) {
                await response.body.cancel();
                throw new CommandError('file_too_large', 'Uploads are limited to 25 MiB');
            }

            try {
                for await (const part of response.body) {
                    await execution.checkpoint();
                    size += part.byteLength;
                    if (size > MAX_FILE_BYTES) {
                        throw new CommandError('file_too_large', 'Uploads are limited to 25 MiB');
                    }

                    chunks.push(part);
                }
            } finally {
                await response.body.cancel().catch(() => {});
            }

            return Buffer.concat(chunks, size);
        }

        throw new CommandError('download_failed', 'File download failed');
    } catch (error) {
        execution.throwIfAborted();
        if (error instanceof CommandError) {
            throw error;
        }

        // Never retain signed URLs from fetch errors or their causes in operation results/logs.
        throw new CommandError('download_failed', 'File download failed or timed out; request a fresh file reference');
    }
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
