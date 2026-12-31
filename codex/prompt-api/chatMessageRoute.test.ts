import Fastify from 'fastify';
import pino from 'pino';
import { CHAT_MESSAGE_PATH } from 'senaev-utils/src/promptApi/chatMessageContract';
import {
    describe, expect, it, vi,
} from 'vitest';

import { chatMessageRoute } from './chatMessageRoute';

describe('chatMessageRoute', () => {
    it.each([
        {
            name: 'accepts UTF-8 text that fits the command argument',
            text: 'я'.repeat(60_000),
            statusCode: 200,
            calls: 1,
        },
        {
            name: 'rejects UTF-8 text that exceeds the byte limit',
            text: 'я'.repeat(60_001),
            statusCode: 400,
            calls: 0,
        },
        {
            name: 'rejects text with a NUL',
            text: 'one\0two',
            statusCode: 400,
            calls: 0,
        },
    ])('$name', async ({
        text, statusCode, calls,
    }) => {
        const server = Fastify();
        const sendChatMessage = vi.fn();

        await server.register(chatMessageRoute, {
            sendChatMessage,
            logger: pino({ enabled: false }),
        });

        const response = await server.inject({
            method: 'POST',
            url: CHAT_MESSAGE_PATH,
            payload: {
                chatId: '00000000-0000-7000-8000-000000000001',
                text,
            },
        });

        expect(response.statusCode).toBe(statusCode);
        expect(sendChatMessage).toHaveBeenCalledTimes(calls);
    });
});
