import type { FastifyInstance } from 'fastify';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { isDateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import type { DiaryTrackingValue } from 'senaev-utils/src/obsidianDailyNotes/diaryTracking';
import { isDiaryName } from 'senaev-utils/src/obsidianDailyNotes/diaryScores';
import { isBoolean } from 'senaev-utils/src/types/Boolean';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isNumber } from 'senaev-utils/src/types/Number/Number';
import { isPositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { isNonEmptyString } from 'senaev-utils/src/utils/String/NonEmptyString/NonEmptyString';

import {
    readDiaryTrackingItemExplanation, readDiaryTrackingItemsState, setDiaryTrackingItem, setDiaryTrackingItemsMessageId,
} from '../diary-tracking-items/diaryTrackingItems';
import type { VaultToolsConfig } from '../vault-tools/vaultToolsConfig';

import { sendBadRequest } from './sendBadRequest';
import { sendError } from './sendError';

/** `null` clears the item. Whether the value fits the kind of the item is checked when it is set. */
function isDiaryTrackingValue(value: unknown): value is DiaryTrackingValue {
    return value === null || isBoolean(value) || isNumber(value);
}

/**
 * The diary tracking items of a daily note and the id of its Telegram message, for the evening
 * message of cluster-helper (`senaev-utils/src/obsidianDailyNotes/diaryTrackingItemsMessage.ts`).
 */
export function registerDiaryTrackingItemsRoutes(
    server: Pick<FastifyInstance, 'get' | 'post' | 'put'>,
    config: VaultToolsConfig
): void {
    server.get<{ Querystring: { date?: string; person?: string } }>('/diary-tracking-items', async (request, reply) => {
        const { date, person } = request.query;

        if (!isDateString(date) || !isDiaryName(person)) {
            return sendBadRequest(reply, 'Query parameters "date" (YYYY-MM-DD) and "person" (a person name) are required');
        }

        try {
            const execution = createCommandExecution();
            const state = await readDiaryTrackingItemsState({
                config,
                date,
                person,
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
            return sendBadRequest(reply, 'Query parameter "id" must be a diary check or score property');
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
                    message: 'No explanation is available for this item',
                });
            }

            if (result.error !== undefined) {
                return reply.code(422).send({
                    status: 'error',
                    code: 'invalid_item_note',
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
                action: 'read the diary tracking item explanation',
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

        if (!isDateString(date) || !isString(id) || !isDiaryTrackingValue(value)) {
            return sendBadRequest(reply, 'Expected { date: "YYYY-MM-DD", id: string, value: boolean, number or null }');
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

    server.put<{ Body: unknown }>('/diary-tracking-items/message', async (request, reply) => {
        const { body } = request;

        if (!isObject(body)) {
            return sendBadRequest(reply, 'Request body must be a JSON object');
        }

        const {
            date, person, messageId,
        } = body;

        if (!isDateString(date) || !isDiaryName(person) || !isPositiveInteger(messageId)) {
            return sendBadRequest(reply, 'Expected { date: "YYYY-MM-DD", person: a person name, messageId: positive integer }');
        }

        try {
            const execution = createCommandExecution();

            await setDiaryTrackingItemsMessageId({
                config,
                date,
                person,
                messageId,
                execution,
            });

            return reply.code(204).send();
        } catch (error) {
            return sendError({
                reply,
                error,
                action: 'keep the diary tracking items message id',
            });
        }
    });
}
