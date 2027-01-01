import type { FastifyInstance } from 'fastify';
import { isDateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { isString } from 'senaev-utils/src/utils/String/isString';

import { logger } from '../logger';

import type { DiaryTrackingItemsReminder } from './diaryTrackingItemsReminder';

/**
 * Called by the n8n `diary-tracking-items-reminder` workflow at the start of the evening with today's
 * date: sends the message of each person for their empty diary tracking items of `date`. Calling it
 * again for the same day only brings the messages up to date. One failed message does not stop the
 * others; the answer is an error when any of them failed.
 */
export function registerSendDiaryTrackingItemsRoute(
    server: Pick<FastifyInstance, 'post'>,
    reminders: readonly Pick<DiaryTrackingItemsReminder, 'person' | 'send'>[]
): void {
    server.post<{ Body: unknown }>('/diary-tracking-items/send', async (request, reply) => {
        const { body } = request;
        const date = isObject(body) ? body.date : undefined;

        if (!isDateString(date)) {
            return reply.code(400).send({
                status: 'error',
                message: 'Expected { date: "YYYY-MM-DD" }',
            });
        }

        const sending = reminders.map((reminder) => reminder.send(date));
        const outcomes = await Promise.allSettled(sending);
        const results = [];
        const errors = [];

        for (const [
            index,
            outcome,
        ] of outcomes.entries()) {
            const person = reminders[index]?.person;

            if (outcome.status === 'fulfilled') {
                logger.info({
                    ...outcome.value,
                    person,
                }, '✅ Diary tracking items reminder done');
                results.push({
                    person,
                    result: outcome.value.status,
                });
                continue;
            }

            logger.error({
                err: outcome.reason,
                person,
            }, '❌ Failed to send the diary tracking items message');
            errors.push(`${person}: ${stringifyUnknownError(outcome.reason)}`);
        }

        if (errors.length > 0) {
            return reply.code(502).send({
                status: 'error',
                message: errors.join('; '),
            });
        }

        return reply.code(200).send({
            status: 'ok',
            date,
            results,
        });
    });
}

/** Called by obsidian-sync when a daily note with the diary tracking items message of `person` changed. */
export function registerDiaryTrackingItemsChangedRoute(
    server: Pick<FastifyInstance, 'post'>,
    reminders: readonly Pick<DiaryTrackingItemsReminder, 'person' | 'noteChanged'>[]
): void {
    server.post<{ Body: unknown }>('/diary-tracking-items/changed', async (request, reply) => {
        const { body } = request;
        const date = isObject(body) ? body.date : undefined;
        const person = isObject(body) ? body.person : undefined;

        if (!isDateString(date) || !isString(person)) {
            return reply.code(400).send({
                status: 'error',
                message: 'Expected { date: "YYYY-MM-DD", person: string }',
            });
        }

        const reminder = reminders.find((candidate) => candidate.person === person);

        if (reminder === undefined) {
            return reply.code(404).send({
                status: 'error',
                message: `No diary tracking items reminder of ${person}`,
            });
        }

        try {
            await reminder.noteChanged(date);

            return reply.code(200).send({ status: 'ok' });
        } catch (error) {
            logger.error({
                err: error,
                date,
                person,
            }, '❌ Failed to update the diary tracking items message');

            return reply.code(502).send({
                status: 'error',
                message: stringifyUnknownError(error),
            });
        }
    });
}
