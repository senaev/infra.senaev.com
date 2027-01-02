import type { FastifyInstance } from 'fastify';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isDateString } from 'senaev-utils/src/types/Time/DateString/DateString';

import type { createTelegramDiaryTracking } from '../diary-tracking-items/createTelegramDiaryTracking';
import { logger } from '../logger';

import { sendBadRequest } from './sendBadRequest';

export function registerDiaryTrackingReminderRoute(
    server: Pick<FastifyInstance, 'post'>,
    send: ReturnType<typeof createTelegramDiaryTracking>['send']
): void {
    server.post<{ Body: unknown }>('/diary-tracking-items/send', async (request, reply) => {
        const { body } = request;
        const date = isObject(body) ? body.date : undefined;

        if (!isDateString(date)) {
            return sendBadRequest(reply, 'Expected { date: "YYYY-MM-DD" }');
        }

        try {
            const results = await send(date);

            if (!results.includes('failed')) {
                logger.info({
                    date,
                    results,
                }, '✅ Diary tracking reminder done');

                return reply.code(200).send({
                    status: 'ok',
                    date,
                    results,
                });
            }
        } catch {
            logger.error({ date }, '❌ Could not prepare the diary tracking reminder. Check the recipient bindings and daily note.');
        }

        return reply.code(502).send({
            status: 'error',
            message: 'Could not deliver the diary tracking reminders',
        });
    });
}
