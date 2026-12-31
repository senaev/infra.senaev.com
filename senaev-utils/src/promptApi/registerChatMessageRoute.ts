import type { FastifyInstance } from 'fastify';
import type { Logger } from 'pino';

import { isObject } from '../types/Object/Object';
import { stringifyUnknownError } from '../utils/Error/stringifyUnknownError/stringifyUnknownError';
import { isString } from '../utils/String/isString';

import { CHAT_MESSAGE_PATH, type ChatMessageSender } from './chatMessageContract';
import { MAX_PROMPT_LENGTH } from './promptApiContract';

export function registerChatMessageRoute({
    server, sendChatMessage, logger, isChatId, chatIdExample,
}: {
    server: Pick<FastifyInstance, 'post'>;
    sendChatMessage: ChatMessageSender;
    logger: Pick<Logger, 'info' | 'error'>;
    isChatId: (value: string) => boolean;
    chatIdExample: string;
}): void {
    server.post<{ Body: unknown }>(CHAT_MESSAGE_PATH, async (request, reply) => {
        const { chatId, text } = isObject(request.body) ? request.body : {};
        const isChatIdValid = isString(chatId) && isChatId(chatId);
        const isTextValid = isString(text) && text.trim() !== '' && text.length <= MAX_PROMPT_LENGTH;

        if (!isChatIdValid || !isTextValid) {
            return reply.code(400).send({
                status: 'error',
                message: `The body must be { "chatId": "${chatIdExample}", "text": "<text up to ${MAX_PROMPT_LENGTH} characters>" }`,
            });
        }

        try {
            await sendChatMessage({
                chatId,
                text,
            });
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
