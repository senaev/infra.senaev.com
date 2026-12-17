import type { FastifyInstance } from 'fastify';
import { isDailyNoteDate } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { isString } from 'senaev-utils/src/utils/String/isString';

import { logger } from '../logger';

import type { DiaryTrackingItemsReminder } from './diaryTrackingItemsReminder';

/**
 * Called by the n8n `diary-tracking-items-reminder` workflow at the start of the evening with today's
 * date: sends the message for the empty diary tracking items of `date`. Calling it again for the same
 * day only brings the message up to date.
 */
export function registerSendDiaryTrackingItemsRoute(
    server: Pick<FastifyInstance, 'post'>,
    reminder: Pick<DiaryTrackingItemsReminder, 'send'>
): void {
    server.post<{ Body: unknown }>('/diary-tracking-items/send', async (request, reply) => {
        const { body } = request;
        const date = isObject(body) ? body.date : undefined;

        if (!isString(date) || !isDailyNoteDate(date)) {
            return reply.code(400).send({
                status: 'error',
                message: 'Expected { date: "YYYY-MM-DD" }',
            });
        }

        try {
            const result = await reminder.send(date);

            logger.info(result, '✅ Diary tracking items reminder done');

            return reply.code(200).send({
                status: 'ok',
                result: result.status,
                date: result.date,
            });
        } catch (error) {
            logger.error(error, '❌ Failed to send the diary tracking items message');

            return reply.code(502).send({
                status: 'error',
                message: stringifyUnknownError(error),
            });
        }
    });
}

/** Called by obsidian-sync when a daily note with a diary tracking items message changed. */
export function registerDiaryTrackingItemsChangedRoute(
    server: Pick<FastifyInstance, 'post'>,
    reminder: Pick<DiaryTrackingItemsReminder, 'noteChanged'>
): void {
    server.post<{ Body: unknown }>('/diary-tracking-items/changed', async (request, reply) => {
        const { body } = request;
        const date = isObject(body) ? body.date : undefined;

        if (!isString(date) || !isDailyNoteDate(date)) {
            return reply.code(400).send({
                status: 'error',
                message: 'Expected { date: "YYYY-MM-DD" }',
            });
        }

        try {
            await reminder.noteChanged(date);

            return reply.code(200).send({ status: 'ok' });
        } catch (error) {
            logger.error({
                err: error,
                date,
            }, '❌ Failed to update the diary tracking items message');

            return reply.code(502).send({
                status: 'error',
                message: stringifyUnknownError(error),
            });
        }
    });
}
