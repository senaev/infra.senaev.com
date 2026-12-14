import type { FastifyInstance, FastifyReply } from 'fastify';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { CommandError } from 'senaev-utils/src/commands/CommandError';
import { isDailyNoteDate } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { DIARY_SCORE_MAX, DIARY_SCORE_MIN } from 'senaev-utils/src/obsidianDailyNotes/diaryScores';
import { todayIsoDay } from 'senaev-utils/src/obsidianReminders/isoDay';
import { REMINDERS_TIME_ZONE } from 'senaev-utils/src/obsidianVaultTools/vaultToolLimits';
import { isObjectOrArray } from 'senaev-utils/src/types/Object/Object';
import { isInteger } from 'senaev-utils/src/types/Number/Integer';
import { isPositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import { isString } from 'senaev-utils/src/utils/String/isString';

import {
    readDiaryScoresState, setDiaryScore, setDiaryScoresMessageId,
} from '../diary-scores/diaryScores';
import type { DiaryScoresMessageWatch } from '../diary-scores/watchDiaryScoresMessages';
import { logger } from '../logger';
import type { VaultToolsConfig } from '../vault-tools/vaultToolsConfig';

const ERROR_STATUS: Partial<Record<CommandError['code'], number>> = {
    invalid_arguments: 400,
    not_found: 404,
    conflict: 409,
};

function sendBadRequest(reply: FastifyReply, message: string) {
    return reply.code(400).send({
        status: 'error',
        message,
    });
}

function sendError(reply: FastifyReply, error: unknown, action: string) {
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

function isDate(value: unknown): value is string {
    return isString(value) && isDailyNoteDate(value);
}

function isScoreValue(value: unknown): value is number {
    if (!isInteger(value)) {
        return false;
    }

    return value >= DIARY_SCORE_MIN && value <= DIARY_SCORE_MAX;
}

/**
 * The diary scores of a daily note and the id of its open Telegram message, for the evening
 * message of cluster-helper (`senaev-utils/src/obsidianDailyNotes/diaryScoresMessage.ts`).
 */
export function registerDiaryScoresRoutes(
    server: Pick<FastifyInstance, 'get' | 'post' | 'put'>,
    { config, watch }: { config: VaultToolsConfig; watch: Pick<DiaryScoresMessageWatch, 'track' | 'untrack'> }
): void {
    // Without `date`: today in the owner's time zone.
    server.get<{ Querystring: { date?: string } }>('/diary-scores', async (request, reply) => {
        const date = request.query.date ?? todayIsoDay(REMINDERS_TIME_ZONE);

        if (!isDate(date)) {
            return sendBadRequest(reply, 'Query parameter "date" must be a day in YYYY-MM-DD format');
        }

        try {
            const execution = createCommandExecution();
            const state = await readDiaryScoresState(config, date, execution);

            return reply.code(200).send(state);
        } catch (error) {
            return sendError(reply, error, 'read the diary scores');
        }
    });

    server.post<{ Body: unknown }>('/diary-scores/value', async (request, reply) => {
        const { body } = request;

        if (!isObjectOrArray(body)) {
            return sendBadRequest(reply, 'Request body must be a JSON object');
        }

        const {
            date, id, value,
        } = body;

        if (!isDate(date) || !isString(id) || !isScoreValue(value)) {
            return sendBadRequest(reply, `Expected { date: "YYYY-MM-DD", id: string, value: ${DIARY_SCORE_MIN}..${DIARY_SCORE_MAX} }`);
        }

        try {
            const execution = createCommandExecution();

            await setDiaryScore(config, {
                date,
                id,
                value,
            }, execution);

            return reply.code(204).send();
        } catch (error) {
            return sendError(reply, error, 'set a diary score');
        }
    });

    server.put<{ Body: unknown }>('/diary-scores/message', async (request, reply) => {
        const { body } = request;

        if (!isObjectOrArray(body)) {
            return sendBadRequest(reply, 'Request body must be a JSON object');
        }

        const { date, messageId } = body;

        if (!isDate(date) || (messageId !== null && !isPositiveInteger(messageId))) {
            return sendBadRequest(reply, 'Expected { date: "YYYY-MM-DD", messageId: positive integer or null }');
        }

        try {
            const execution = createCommandExecution();

            await setDiaryScoresMessageId(config, {
                date,
                messageId,
            }, execution);
        } catch (error) {
            return sendError(reply, error, 'keep the diary scores message id');
        }

        if (messageId === null) {
            watch.untrack(date);
        } else {
            // After the write, so that the write itself is not reported as a change.
            await watch.track(date);
        }

        return reply.code(204).send();
    });
}
