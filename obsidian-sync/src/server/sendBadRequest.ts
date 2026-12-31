import type { FastifyReply } from 'fastify';

export function sendBadRequest(reply: FastifyReply, message: string): FastifyReply {
    return reply.code(400).send({
        status: 'error',
        message,
    });
}
