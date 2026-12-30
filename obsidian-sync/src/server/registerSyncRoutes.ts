import type { FastifyInstance } from 'fastify';
import type { SyncChanges, SyncLastHandledChange } from 'senaev-utils/src/obsidianSync/SyncApi';
import { isUnsignedIntegerInString } from 'senaev-utils/src/types/Number/UnsignedIntegerInString';
import { MILLISECONDS_IN_SECOND } from 'senaev-utils/src/types/Time/const';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';
import { abortableTimeout } from 'senaev-utils/src/utils/Abort/abortableTimeout/abortableTimeout';
import { isNonEmptyString } from 'senaev-utils/src/utils/String/NonEmptyString/NonEmptyString';

import { logger } from '../logger';
import type { ServerIndex } from '../sync-server/ServerIndex';

import { sendBadRequest } from './sendBadRequest';

const LONGEST_WAIT: Milliseconds = 25 * MILLISECONDS_IN_SECOND;

type ChangesQuery = {
    device?: unknown;
    stateId?: unknown;
    since?: unknown;
};

/** `null` is a device that knows nothing yet, `undefined` is a wrong query. */
function parseLastHandledChange({ stateId, since }: ChangesQuery): SyncLastHandledChange | null | undefined {
    if (stateId === undefined && since === undefined) {
        return null;
    }

    if (!isNonEmptyString(stateId) || !isUnsignedIntegerInString(since)) {
        return undefined;
    }

    return {
        stateId,
        version: Number(since),
    };
}

async function waitForNextChange(index: ServerIndex, signal: AbortSignal): Promise<void> {
    const changed = new AbortController();
    const unsubscribe = index.onChange(() => changed.abort());
    const waitingSignal = AbortSignal.any([
        signal,
        changed.signal,
    ]);

    await abortableTimeout(LONGEST_WAIT, waitingSignal);
    unsubscribe();
}

/** The HTTP side of `SyncApi` from `senaev-utils/src/obsidianSync/SyncApi.ts`. */
export function registerSyncRoutes(server: Pick<FastifyInstance, 'addHook' | 'get'>, index: ServerIndex): void {
    const closing = new AbortController();

    // Otherwise the server waits for the waiting devices before it closes.
    server.addHook('preClose', (done) => {
        closing.abort();
        done();
    });

    server.get<{ Querystring: ChangesQuery }>('/obsidian-sync/changes', async (request, reply) => {
        const { device } = request.query;
        const after = parseLastHandledChange(request.query);

        if (!isNonEmptyString(device)) {
            return sendBadRequest(reply, 'Query parameter "device" must be the name of the device');
        }

        if (after === undefined) {
            return sendBadRequest(reply, 'Query parameters "stateId" and "since" must be a state ID and a version, or both absent');
        }

        const disconnected = new AbortController();

        reply.raw.on('close', () => disconnected.abort());

        let result: SyncChanges = index.getChanges(after);

        if (result.changes.length === 0 && result.lastChange.stateId === after?.stateId) {
            const signal = AbortSignal.any([
                closing.signal,
                disconnected.signal,
            ]);

            await waitForNextChange(index, signal);
            result = index.getChanges(after);
        }

        if (closing.signal.aborted) {
            // Otherwise the connection stays open for the next request and holds back the closing.
            reply.header('connection', 'close');
        }

        if (!disconnected.signal.aborted) {
            for (const { path } of result.changes) {
                logger.info({
                    device,
                    ...index.getRow(path),
                }, '📋 Change listed to a device');
            }
        }

        return reply.code(200).send(result);
    });
}
