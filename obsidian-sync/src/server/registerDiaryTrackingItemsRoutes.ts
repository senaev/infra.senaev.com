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
    readDiaryTrackingItemsState, setDiaryTrackingItem, setDiaryTrackingItemsMessageId,
} from '../diary-tracking-items/diaryTrackingItems';
import type { DiaryTrackingItemsMessageWatch } from '../diary-tracking-items/watchDiaryTrackingItemsMessages';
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
 * The diary tracking items of a daily note and the id of its Telegram message, for the evening
 * message of cluster-helper (`senaev-utils/src/obsidianDailyNotes/diaryTrackingItemsMessage.ts`).
 */
export function registerDiaryTrackingItemsRoutes(
    server: Pick<FastifyInstance, 'get' | 'post' | 'put'>,
    { config, watch }: { config: VaultToolsConfig; watch: Pick<DiaryTrackingItemsMessageWatch, 'track'> }
): void {
    // Without `date`: today in the owner's time zone.
    server.get<{ Querystring: { date?: string } }>('/diary-tracking-items', async (request, reply) => {
        const date = request.query.date ?? todayIsoDay(REMINDERS_TIME_ZONE);

        if (!isDate(date)) {
            return sendBadRequest(reply, 'Query parameter "date" must be a day in YYYY-MM-DD format');
        }

        try {
            const execution = createCommandExecution();
            const state = await readDiaryTrackingItemsState(config, date, execution);

            return reply.code(200).send(state);
        } catch (error) {
            return sendError(reply, error, 'read the diary tracking items');
        }
    });

    server.post<{ Body: unknown }>('/diary-tracking-items/value', async (request, reply) => {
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

            await setDiaryTrackingItem(config, {
                date,
                id,
                value,
            }, execution);

            return reply.code(204).send();
        } catch (error) {
            return sendError(reply, error, 'set a diary tracking item');
        }
    });

    server.put<{ Body: unknown }>('/diary-tracking-items/message', async (request, reply) => {
        const { body } = request;

        if (!isObjectOrArray(body)) {
            return sendBadRequest(reply, 'Request body must be a JSON object');
        }

        const { date, messageId } = body;

        if (!isDate(date) || !isPositiveInteger(messageId)) {
            return sendBadRequest(reply, 'Expected { date: "YYYY-MM-DD", messageId: positive integer }');
        }

        try {
            const execution = createCommandExecution();

            await setDiaryTrackingItemsMessageId(config, {
                date,
                messageId,
            }, execution);
        } catch (error) {
            return sendError(reply, error, 'keep the diary tracking items message id');
        }

        watch.track(date);

        return reply.code(204).send();
    });
}
