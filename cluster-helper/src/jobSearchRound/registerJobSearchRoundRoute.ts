import type { FastifyInstance } from 'fastify';

import type { JobSearchRound } from './jobSearchRound';

/**
 * `POST /job-search/round`, called by the n8n `job-search-round` workflow on schedule. The round
 * takes up to two hours, so the answer comes at once: 202 when it started, 409 when one is
 * already running. The round reports its own result and failures to Telegram.
 */
export function registerJobSearchRoundRoute(server: Pick<FastifyInstance, 'post'>, round: Pick<JobSearchRound, 'start'>): void {
    server.post('/job-search/round', (_request, reply) => {
        // Not awaited: the round reports its own end.
        const done = round.start();

        if (done === undefined) {
            return reply.code(409).send({
                status: 'error',
                message: 'A job search round is already running',
            });
        }

        return reply.code(202).send({ status: 'started' });
    });
}
