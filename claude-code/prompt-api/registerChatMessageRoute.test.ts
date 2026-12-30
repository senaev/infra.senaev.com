import Fastify from 'fastify';
import pino from 'pino';
import { isClaudeChatId, type ChatMessageSender } from 'senaev-utils/src/promptApi/chatMessageContract';
import { MAX_PROMPT_LENGTH } from 'senaev-utils/src/promptApi/promptApiContract';
import { registerChatMessageRoute } from 'senaev-utils/src/promptApi/registerChatMessageRoute';
import {
    describe, expect, it, vi,
} from 'vitest';

const CHAT_ID = 'session_01ABCdef';

function createServer(sendChatMessage: ChatMessageSender) {
    const server = Fastify();

    registerChatMessageRoute({
        server,
        sendChatMessage,
        logger: pino({ enabled: false }),
        isChatId: isClaudeChatId,
        chatIdExample: 'session_...',
    });

    return server;
}

describe('registerChatMessageRoute', () => {
    it('sends the text to the chat', async () => {
        const sendChatMessage = vi.fn<ChatMessageSender>().mockResolvedValue(undefined);
        const response = await createServer(sendChatMessage).inject({
            method: 'POST',
            url: '/chat-message',
            payload: {
                chatId: CHAT_ID,
                text: 'PR #1 was merged',
            },
        });

        expect(response.statusCode).toBe(200);
        expect(sendChatMessage).toHaveBeenCalledExactlyOnceWith({
            chatId: CHAT_ID,
            text: 'PR #1 was merged',
        });
    });

    it.each([
        [
            'no chat',
            { text: 'x' },
        ],
        [
            'text that would start a new chat',
            {
                chatId: 'Fix the bug',
                text: 'x',
            },
        ],
        [
            'an option of the CLI',
            {
                chatId: '--settings',
                text: 'x',
            },
        ],
        [
            'an empty text',
            {
                chatId: CHAT_ID,
                text: ' ',
            },
        ],
        [
            'a text that is too long',
            {
                chatId: CHAT_ID,
                text: 'x'.repeat(MAX_PROMPT_LENGTH + 1),
            },
        ],
    ])('rejects %s', async (_name, payload) => {
        const sendChatMessage = vi.fn<ChatMessageSender>();
        const response = await createServer(sendChatMessage).inject({
            method: 'POST',
            url: '/chat-message',
            payload,
        });

        expect(response.statusCode).toBe(400);
        expect(sendChatMessage).not.toHaveBeenCalled();
    });

    it('answers 502 when the message is not sent', async () => {
        const server = createServer(() => Promise.reject(new Error('session is archived')));
        const response = await server.inject({
            method: 'POST',
            url: '/chat-message',
            payload: {
                chatId: CHAT_ID,
                text: 'x',
            },
        });
        const body = response.json();

        expect(response.statusCode).toBe(502);
        expect(body).toEqual({
            status: 'error',
            message: 'session is archived',
        });
    });
});
