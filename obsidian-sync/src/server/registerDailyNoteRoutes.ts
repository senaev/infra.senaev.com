import type { FastifyInstance } from 'fastify';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isDateString } from 'senaev-utils/src/types/Time/DateString/DateString';

import { createMissingDailyNote } from '../daily-notes/createMissingDailyNote';
import type { VaultToolsConfig } from '../vault-tools/vaultToolsConfig';

import { sendBadRequest } from './sendBadRequest';
import { sendError } from './sendError';

/** The daily notes of the diary, for services that need the note of a day before they use it. */
export function registerDailyNoteRoutes(server: Pick<FastifyInstance, 'post'>, config: VaultToolsConfig): void {
    /** Creates the daily note of `date` when it is missing; answers `{ created }`. */
    server.post<{ Body: unknown }>('/daily-notes', async (request, reply) => {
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
}
