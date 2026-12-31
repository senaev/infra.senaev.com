import type { MtlsFetch } from 'senaev-utils/src/utils/mtls/mtlsClient';
import {
    describe, expect, it, vi,
} from 'vitest';

import { createSendChatMessage } from './chatMessageApi';

const MESSAGE = {
    chatId: 'session_01ABCdef',
    text: 'Hello',
};

describe('createSendChatMessage', () => {
    it('posts the message to the agent', async () => {
        const fetch = vi.fn<MtlsFetch>().mockResolvedValue(new Response('{"status":"ok"}'));

        await createSendChatMessage({ fetch })(MESSAGE);

        expect(fetch).toHaveBeenCalledExactlyOnceWith('/chat-message', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{"chatId":"session_01ABCdef","text":"Hello"}',
        });
    });

    it('fails when the agent does not take the message', async () => {
        const fetch = vi.fn<MtlsFetch>().mockResolvedValue(new Response(
            '{"status":"error","message":"session is archived"}',
            { status: 502 }
        ));

        const sending = createSendChatMessage({ fetch })(MESSAGE);

        await expect(sending).rejects.toThrow('session is archived');
    });
});
