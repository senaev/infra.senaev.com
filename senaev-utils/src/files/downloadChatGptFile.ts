import { CommandError, invalidArguments } from '../commands/CommandError';
import type { CommandExecution } from '../commands/CommandExecution';
import type { Bytes } from '../types/Bytes/Bytes';
import { formatBytes } from '../types/Bytes/formatBytes/formatBytes';
import type { Milliseconds } from '../types/Time/Milliseconds';

const REDIRECT_STATUSES = [
    301,
    302,
    303,
    307,
    308,
];
const MAX_REDIRECTS = 3;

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

/**
 * Downloads a ChatGPT file and gives its bytes to `onChunk` in order: the caller keeps them in
 * memory or writes them to disk. Redirects must pass the same origin policy. Never puts the
 * signed URL into an error: errors reach results and logs.
 */
export async function downloadChatGptFile({
    url: input, execution, maxBytes, timeoutMs, onChunk,
}: {
    url: string;
    execution: CommandExecution;
    maxBytes: Bytes;
    timeoutMs: Milliseconds;
    onChunk: (chunk: Buffer) => Promise<void> | void;
}): Promise<{ size: Bytes }> {
    const tooLarge = () => new CommandError('file_too_large', `Uploads are limited to ${formatBytes(maxBytes)}`);
    const signal = AbortSignal.any([
        execution.signal,
        AbortSignal.timeout(timeoutMs),
    ]);
    let url = validateDownloadUrl(input);
    let size: Bytes = 0;

    try {
        for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
            const response = await fetch(url, {
                redirect: 'manual',
                signal,
            });

            if (REDIRECT_STATUSES.includes(response.status)) {
                const location = response.headers.get('location');

                await response.body?.cancel();
                if (location === null || redirects === MAX_REDIRECTS) {
                    throw new CommandError('download_failed', 'File download redirect limit reached');
                }

                const next = new URL(location, url);

                url = validateDownloadUrl(next.href);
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

                    await onChunk(chunk);
                }
            } finally {
                await reader.cancel().catch(() => {});
            }

            return { size };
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
