import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import { retryFunctionWrapper } from 'senaev-utils/src/utils/retryFunctionWrapper/retryFunctionWrapper';

import { logger } from './logger';

const SEND_TIMEOUT_MS = 60_000;
const SEND_ATTEMPTS = 10;
const RETRY_DELAY_MS = 30_000;

export type ClusterHelperApi = ReturnType<typeof createClusterHelperApi>;

export function createClusterHelperApi(client: Pick<MtlsClient, 'fetch'>) {
    async function postCleanupNotification(text: string): Promise<void> {
        const response = await client.fetch('/media-server/cleanup-notification', {
            method: 'POST',
            signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text }),
        });

        if (!response.ok) {
            throw new Error(`cluster-helper responded with status=[${response.status}]`);
        }
    }

    return {
        /**
         * Posts Telegram Rich Markdown to the chat of this media workspace, which cluster-helper
         * knows from the client certificate. The retries outlast a restart of cluster-helper.
         */
        sendCleanupNotification: retryFunctionWrapper({
            fn: postCleanupNotification,
            attempts: SEND_ATTEMPTS,
            delay: RETRY_DELAY_MS,
            onFailAttempt: (error, attemptIndex) => {
                logger.warn({
                    err: error,
                    attempt: attemptIndex + 1,
                    attempts: SEND_ATTEMPTS,
                }, '⚠️ Failed to send disk cleanup notification');
            },
        }),
    };
}
