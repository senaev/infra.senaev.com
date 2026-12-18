import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';

import { CommandError, invalidArguments } from '../commands/CommandError';
import type { CommandExecution } from '../commands/CommandExecution';
import type { Bytes } from '../types/Bytes/Bytes';
import type { AbsolutePath } from '../types/Path/AbsolutePath';
import type { Milliseconds } from '../types/Time/Milliseconds';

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

function formatMebibytes(bytes: Bytes): string {
    return `${Math.floor(bytes / (1024 * 1024))} MiB`;
}

/**
 * Downloads a ChatGPT file to `target`, a new file that must not exist yet. Redirects must pass
 * the same origin policy. Never puts the signed URL into an error: errors reach results and logs.
 */
export async function downloadChatGptFile({
    url: input, target, execution, maxBytes, timeoutMs,
}: {
    url: string;
    target: AbsolutePath;
    execution: CommandExecution;
    maxBytes: Bytes;
    timeoutMs: Milliseconds;
}): Promise<{ size: Bytes; hash: string }> {
    const tooLarge = () => new CommandError('file_too_large', `Files are limited to ${formatMebibytes(maxBytes)}`);
    const signal = AbortSignal.any([
        execution.signal,
        AbortSignal.timeout(timeoutMs),
    ]);
    let url = validateDownloadUrl(input);
    const handle = await open(target, 'wx');
    const digest = createHash('sha256');
    let size: Bytes = 0;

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

            if (length !== null && Number(length) > maxBytes) {
                await response.body.cancel();
                throw tooLarge();
            }

            const reader = response.body.getReader();

            try {
                for (let part = await reader.read(); !part.done; part = await reader.read()) {
                    await execution.checkpoint();
                    size += part.value.byteLength;
                    if (size > maxBytes) {
                        throw tooLarge();
                    }

                    const chunk = Buffer.from(part.value);

                    digest.update(chunk);
                    await handle.writeFile(chunk);
                }
            } finally {
                await reader.cancel().catch(() => {});
            }

            return {
                size,
                hash: digest.digest('hex'),
            };
        }

        throw new CommandError('download_failed', 'File download failed');
    } catch (error) {
        execution.throwIfAborted();
        if (error instanceof CommandError) {
            throw error;
        }

        // Never retain signed URLs from fetch errors or their causes in operation results/logs.
        throw new CommandError('download_failed', 'File download failed or timed out; request a fresh file reference');
    } finally {
        await handle.close();
    }
}
