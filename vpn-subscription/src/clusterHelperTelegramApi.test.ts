import {
    describe, expect, it, vi,
} from 'vitest';

import { createClusterHelperTelegramApi } from './clusterHelperTelegramApi.ts';

describe('createClusterHelperTelegramApi', () => {
    it('posts the message to the send-message route of cluster-helper through the client', async () => {
        const response = new Response(null, { status: 204 });
        const fetch = vi.fn().mockResolvedValue(response);
        const telegramApi = createClusterHelperTelegramApi({ fetch });

        const sendMessageResult = await telegramApi.sendMessage({
            chatId: '42',
            text: 'hello',
        });

        expect(sendMessageResult).toBe(response);
        expect(fetch).toHaveBeenCalledExactlyOnceWith('/telegram/send-message', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                chatId: '42',
                text: 'hello',
            }),
        });
    });
});
