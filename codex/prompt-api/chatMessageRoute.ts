import type { FastifyPluginCallback } from 'fastify';
import type { Logger } from 'pino';
import type { ChatMessageSender } from 'senaev-utils/src/promptApi/chatMessageContract';
import { registerChatMessageRoute } from 'senaev-utils/src/promptApi/registerChatMessageRoute';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { isUuid } from 'senaev-utils/src/utils/String/Uuid/Uuid';

// Leave space for the flag name and terminator within Linux's per-argument limit.
const MAX_MESSAGE_BYTES = 120_000;

export const chatMessageRoute: FastifyPluginCallback<{
    sendChatMessage: ChatMessageSender;
    logger: Pick<Logger, 'info' | 'error'>;
}> = (server, { sendChatMessage, logger }, done) => {
    server.addHook('preValidation', (request, reply, next) => {
        const { text } = isObject(request.body) ? request.body : {};

        if (isString(text) && (Buffer.byteLength(text, 'utf8') > MAX_MESSAGE_BYTES || text.includes('\0'))) {
            reply.code(400).send({
                status: 'error',
                message: `The text must fit in ${MAX_MESSAGE_BYTES} UTF-8 bytes and contain no NUL characters`,
            });

            return;
        }

        next();
    });

    registerChatMessageRoute({
        server,
        sendChatMessage,
        logger,
        isChatId: isUuid,
        chatIdExample: '<thread UUID>',
    });
    done();
};
