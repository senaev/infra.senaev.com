import type { FastifyInstance } from 'fastify';
import type { Logger } from 'pino';
import {
    CHAT_MESSAGE_PATH, type ChatMessage, isClaudeChatId,
} from 'senaev-utils/src/promptApi/chatMessageContract';
import { MAX_PROMPT_LENGTH } from 'senaev-utils/src/promptApi/promptApiContract';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { isString } from 'senaev-utils/src/utils/String/isString';

import type { ChatMessageSender } from './sendChatMessage';

function parseChatMessage(body: unknown): ChatMessage | undefined {
    if (!isObject(body)) {
        return undefined;
    }

    const { chatId, text } = body;
    const isChatIdValid = isString(chatId) && isClaudeChatId(chatId);
    const isTextValid = isString(text) && text.trim() !== '' && text.length <= MAX_PROMPT_LENGTH;

    if (!isChatIdValid || !isTextValid) {
        return undefined;
    }

    return {
        chatId,
        text,
    };
}

export function registerChatMessageRoute({
    server, sendChatMessage, logger,
}: {
    server: Pick<FastifyInstance, 'post'>;
    sendChatMessage: ChatMessageSender;
    logger: Pick<Logger, 'info' | 'error'>;
}): void {
    server.post<{ Body: unknown }>(CHAT_MESSAGE_PATH, async (request, reply) => {
        const chatMessage = parseChatMessage(request.body);

        if (chatMessage === undefined) {
            return reply.code(400).send({
                status: 'error',
                message: `The body must be { "chatId": "session_...", "text": "<text up to ${MAX_PROMPT_LENGTH} characters>" }`,
            });
        }

        const { chatId, text } = chatMessage;

        try {
            await sendChatMessage(chatMessage);
        } catch (error) {
            logger.error(error, '❌ Could not send a message to a chat');

            return reply.code(502).send({
                status: 'error',
                message: stringifyUnknownError(error),
            });
        }

        logger.info({
            chatId,
            textLength: text.length,
        }, '✉️ Sent a message to a chat');

        return reply.send({ status: 'ok' });
    });
}
