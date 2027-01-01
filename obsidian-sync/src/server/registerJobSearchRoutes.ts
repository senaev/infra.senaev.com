import type { FastifyInstance } from 'fastify';
import { isObjectOrArray } from 'senaev-utils/src/types/Object/Object';
import { isTimeOfDayString } from 'senaev-utils/src/types/Time/TimeOfDayString/TimeOfDayString';
import { isString } from 'senaev-utils/src/utils/String/isString';

import { prependRecommendationsRecord } from '../jobSearch/prependRecommendationsRecord';
import { logger } from '../logger';
import type { VaultToolsConfig } from '../vault-tools/vaultToolsConfig';

const MAX_TEXT_LENGTH = 100_000;

/** A real calendar day, e.g. not `2026-02-30`. */
function isValidDate(date: unknown): date is string {
    return isString(date) && /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
}

export function registerJobSearchRoutes(server: Pick<FastifyInstance, 'post'>, config: VaultToolsConfig): void {
    // From cluster-helper's job search round: the answer of a round, as posted to Telegram.
    server.post<{ Body: unknown }>('/job-search/recommendations', async (request, reply) => {
        const body = isObjectOrArray(request.body) ? request.body : {};
        const {
            date, time, text,
        } = body;

        if (!isValidDate(date) || !isTimeOfDayString(time)) {
            return reply.code(400).type('text/plain').send('Fields "date" (YYYY-MM-DD) and "time" (HH:MM, UTC) are required');
        }

        if (!isString(text) || text.trim() === '' || text.length > MAX_TEXT_LENGTH) {
            return reply.code(400).type('text/plain').send(`Field "text" must be a non-empty string up to ${MAX_TEXT_LENGTH} characters`);
        }

        let added: boolean;

        try {
            added = await prependRecommendationsRecord({
                config,
                heading: `## [[${date}]] ${time} UTC`,
                text,
            });
        } catch (error) {
            logger.error(error, '❌ Failed to add the job search recommendations');

            return reply.code(500).type('text/plain').send('Internal Server Error');
        }

        logger.info({
            date,
            time,
            textLength: text.length,
        }, added ? '✅ Job search recommendations added' : '🔁 Job search recommendations were already there');

        if (added) {
            return reply.code(201).type('text/plain').send('Created');
        }

        return reply.code(200).type('text/plain').send('Already there');
    });
}
