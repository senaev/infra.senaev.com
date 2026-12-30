import Fastify from 'fastify';
import pino from 'pino';
import {
    describe, expect, it, vi,
} from 'vitest';

import { isUuid } from '../utils/String/Uuid/Uuid';

import {
    CHAT_MESSAGE_PATH, isClaudeChatId, type ChatMessageSender,
} from './chatMessageContract';
import { registerChatMessageRoute } from './registerChatMessageRoute';

const CLAUDE_CHAT_ID = 'session_01ABCdef';
const CODEX_CHAT_ID = '00000000-0000-7000-8000-000000000001';

describe('registerChatMessageRoute', () => {
    it.each([
        {
            agent: 'Claude Code',
            chatId: CLAUDE_CHAT_ID,
            otherChatId: CODEX_CHAT_ID,
            isChatId: isClaudeChatId,
        },
        {
            agent: 'Codex',
            chatId: CODEX_CHAT_ID,
            otherChatId: CLAUDE_CHAT_ID,
            isChatId: isUuid,
        },
    ])('accepts only the chat ID format for $agent', async ({
        chatId, otherChatId, isChatId,
    }) => {
        const server = Fastify();
        const sendChatMessage = vi.fn<ChatMessageSender>().mockResolvedValue(undefined);

        registerChatMessageRoute({
            server,
            logger: pino({ enabled: false }),
            sendChatMessage,
            isChatId,
            chatIdExample: chatId,
        });

        const text = 'PR #1 was merged';
        const rejected = await server.inject({
            method: 'POST',
            url: CHAT_MESSAGE_PATH,
            payload: {
                chatId: otherChatId,
                text,
            },
        });
        const accepted = await server.inject({
            method: 'POST',
            url: CHAT_MESSAGE_PATH,
            payload: {
                chatId,
                text,
            },
        });

        expect(rejected.statusCode).toBe(400);
        expect(accepted.statusCode).toBe(200);
        expect(sendChatMessage).toHaveBeenCalledExactlyOnceWith({
            chatId,
            text,
        });
    });
});
