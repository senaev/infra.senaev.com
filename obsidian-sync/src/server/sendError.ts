import type { FastifyReply } from 'fastify';
import { CommandError } from 'senaev-utils/src/commands/CommandError';

import { logger } from '../logger';

const ERROR_STATUS: Partial<Record<CommandError['code'], number>> = {
    invalid_arguments: 400,
    not_found: 404,
    conflict: 409,
    already_exists: 409,
};

/**
 * Answers with the status of the command error, for example 404 for `not_found`. Any other error is
 * logged as "Failed to `action`" and answered with 500, without its message.
 */
export function sendError({
    reply, error, action,
}: {
    reply: FastifyReply;
    error: unknown;
    action: string;
}): FastifyReply {
    const status = error instanceof CommandError ? ERROR_STATUS[error.code] : undefined;

    if (status !== undefined && error instanceof CommandError) {
        return reply.code(status).send({
            status: 'error',
            code: error.code,
            message: error.message,
        });
    }

    logger.error(error, `❌ Failed to ${action}`);

    return reply.code(500).send({
        status: 'error',
        message: 'Internal Server Error',
    });
}
