import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';

export type ClusterHelperTelegramApi = ReturnType<typeof createClusterHelperTelegramApi>;

/**
 * Posts to Telegram through cluster-helper. Every call goes through the mTLS client, because
 * cluster-helper allows only vpn-subscription, by the name in its client certificate.
 */
export function createClusterHelperTelegramApi(client: Pick<MtlsClient, 'fetch'>) {
    return {
        sendMessage: ({ chatId, text }: { chatId: string; text: string }): Promise<Response> => {
            return client.fetch('/telegram/send-message', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    chatId,
                    text,
                }),
            });
        },
    };
}
