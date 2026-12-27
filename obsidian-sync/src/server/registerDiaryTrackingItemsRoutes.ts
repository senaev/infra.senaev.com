import type { FastifyInstance } from 'fastify';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { isDateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { DIARY_SCORE_MAX, DIARY_SCORE_MIN } from 'senaev-utils/src/obsidianDailyNotes/diaryScores';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { type Integer, isInteger } from 'senaev-utils/src/types/Number/Integer';
import { isPositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { isNonEmptyString } from 'senaev-utils/src/utils/String/NonEmptyString/NonEmptyString';

import {
    createMissingDailyNote, readDiaryTrackingItemExplanation, readDiaryTrackingItemsState, setDiaryTrackingItem, setDiaryTrackingItemsMessageId,
} from '../diary-tracking-items/diaryTrackingItems';
import type { DiaryTrackingItemsMessageWatch } from '../diary-tracking-items/watchDiaryTrackingItemsMessages';
import type { VaultToolsConfig } from '../vault-tools/vaultToolsConfig';

import { sendBadRequest } from './sendBadRequest';
import { sendError } from './sendError';

/** `null` clears the score. */
function isScoreValue(value: unknown): value is Integer | null {
    if (value === null) {
        return true;
    }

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
    server.get<{ Querystring: { date?: string } }>('/diary-tracking-items', async (request, reply) => {
        const { date } = request.query;

        if (!isDateString(date)) {
            return sendBadRequest(reply, 'Query parameter "date" must be a day in YYYY-MM-DD format');
        }

        try {
            const execution = createCommandExecution();
            const state = await readDiaryTrackingItemsState({
                config,
                date,
                execution,
            });

            return reply.code(200).send(state);
        } catch (error) {
            return sendError({
                reply,
                error,
                action: 'read the diary tracking items',
            });
        }
    });

    server.get<{ Querystring: { id?: string } }>('/diary-tracking-items/explanation', async (request, reply) => {
        const { id } = request.query;

        if (!isNonEmptyString(id)) {
            return sendBadRequest(reply, 'Query parameter "id" must be a diary score property');
        }

        try {
            const result = await readDiaryTrackingItemExplanation({
                config,
                id,
                execution: createCommandExecution(),
            });

            if (result === undefined) {
                return reply.code(404).send({
                    status: 'error',
                    message: 'No explanation is available for this score',
                });
            }

            if (result.error !== undefined) {
                return reply.code(422).send({
                    status: 'error',
                    code: 'invalid_score_note',
                    message: result.error.message,
                    notePath: result.notePath,
                    line: result.error.line,
                });
            }

            return reply.code(200).send(result.explanation);
        } catch (error) {
            return sendError({
                reply,
                error,
                action: 'read the diary score explanation',
            });
        }
    });

    server.post<{ Body: unknown }>('/diary-tracking-items/value', async (request, reply) => {
        const { body } = request;

        if (!isObject(body)) {
            return sendBadRequest(reply, 'Request body must be a JSON object');
        }

        const {
            date, id, value,
        } = body;

        if (!isDateString(date) || !isString(id) || !isScoreValue(value)) {
            return sendBadRequest(reply, `Expected { date: "YYYY-MM-DD", id: string, value: ${DIARY_SCORE_MIN}..${DIARY_SCORE_MAX} or null }`);
        }

        try {
            const execution = createCommandExecution();

            await setDiaryTrackingItem({
                config,
                date,
                id,
                value,
                execution,
            });

            return reply.code(204).send();
        } catch (error) {
            return sendError({
                reply,
                error,
                action: 'set a diary tracking item',
            });
        }
    });

    server.post<{ Body: unknown }>('/diary-tracking-items/daily-note', async (request, reply) => {
        const { body } = request;
        const date = isObject(body) ? body.date : undefined;

        if (!isDateString(date)) {
            return sendBadRequest(reply, 'Expected { date: "YYYY-MM-DD" }');
        }

        try {
            const created = await createMissingDailyNote({
                config,
                date,
                execution: createCommandExecution(),
            });

            return reply.code(200).send({ created });
        } catch (error) {
            return sendError({
                reply,
                error,
                action: 'create the daily note',
            });
        }
    });

    server.put<{ Body: unknown }>('/diary-tracking-items/message', async (request, reply) => {
        const { body } = request;

        if (!isObject(body)) {
            return sendBadRequest(reply, 'Request body must be a JSON object');
        }

        const { date, messageId } = body;

        if (!isDateString(date) || !isPositiveInteger(messageId)) {
            return sendBadRequest(reply, 'Expected { date: "YYYY-MM-DD", messageId: positive integer }');
        }

        try {
            const execution = createCommandExecution();

            await setDiaryTrackingItemsMessageId({
                config,
                date,
                messageId,
                execution,
            });
        } catch (error) {
            return sendError({
                reply,
                error,
                action: 'keep the diary tracking items message id',
            });
        }

        watch.track(date);

        return reply.code(204).send();
    });
}
