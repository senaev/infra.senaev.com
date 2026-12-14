import type { FastifyInstance } from 'fastify';
import { isDailyNoteDate } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { isObjectOrArray } from 'senaev-utils/src/types/Object/Object';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { isString } from 'senaev-utils/src/utils/String/isString';

import { logger } from '../logger';

import type { DiaryScoresReminder } from './diaryScoresReminder';

/**
 * Called by the n8n `diary-scores-reminder` workflow at the start of the evening: sends the message
 * for today's empty diary scores. Calling it again the same day only brings the message up to date.
 */
export function registerSendDiaryScoresRoute(
    server: Pick<FastifyInstance, 'post'>,
    reminder: Pick<DiaryScoresReminder, 'send'>
): void {
    server.post('/diary-scores/send', async (_request, reply) => {
        try {
            const result = await reminder.send();

            logger.info(result, '✅ Diary scores reminder done');

            return reply.code(200).send({
                status: 'ok',
                result: result.status,
                date: result.date,
            });
        } catch (error) {
            logger.error(error, '❌ Failed to send the diary scores message');

            return reply.code(502).send({
                status: 'error',
                message: stringifyUnknownError(error),
            });
        }
    });
}

/** Called by obsidian-sync when a daily note with an open diary scores message changed. */
export function registerDiaryScoresChangedRoute(
    server: Pick<FastifyInstance, 'post'>,
    reminder: Pick<DiaryScoresReminder, 'noteChanged'>
): void {
    server.post<{ Body: unknown }>('/diary-scores/changed', async (request, reply) => {
        const { body } = request;
        const date = isObjectOrArray(body) ? body.date : undefined;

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
            }, '❌ Failed to update the diary scores message');

            return reply.code(502).send({
                status: 'error',
                message: stringifyUnknownError(error),
            });
        }
    });
}
