import type { FastifyInstance } from 'fastify';
import { CommandError } from 'senaev-utils/src/commands/CommandError';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type { SyncChanges, SyncLastHandledChange } from 'senaev-utils/src/obsidianSync/SyncApi';
import { isUnsignedIntegerInString } from 'senaev-utils/src/types/Number/UnsignedIntegerInString';
import { MILLISECONDS_IN_SECOND } from 'senaev-utils/src/types/Time/const';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';
import { abortableTimeout } from 'senaev-utils/src/utils/Abort/abortableTimeout/abortableTimeout';
import type { Sha256Hash } from 'senaev-utils/src/utils/crypto/sha256/Sha256Hash';
import { isNonEmptyString } from 'senaev-utils/src/utils/String/NonEmptyString/NonEmptyString';

import { logger } from '../logger';
import type { ServerIndex, ServerIndexRow } from '../sync-server/ServerIndex';
import type { VaultFileManager } from '../vault-store/VaultFileManager';

import { sendBadRequest } from './sendBadRequest';
import { sendError } from './sendError';

const LONGEST_WAIT: Milliseconds = 25 * MILLISECONDS_IN_SECOND;

type ChangesQuery = {
    device?: unknown;
    stateId?: unknown;
    since?: unknown;
};

type FileQuery = {
    device?: unknown;
    hash?: unknown;
};

type SyncSources = {
    index: ServerIndex;
    files: Pick<VaultFileManager, 'readPart'>;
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

async function readFileByHash({ index, files }: SyncSources, hash: Sha256Hash): Promise<{
    row: ServerIndexRow;
    content: Buffer;
}> {
    const row = index.getFileRowByHash(hash);

    if (row === undefined) {
        throw new CommandError('not_found', 'No file has this hash now, ask for the changes again');
    }

    const { bytes, hash: hashOnDisk } = await files.readPart({
        path: row.path,
        offset: 0,
        length: Number.MAX_SAFE_INTEGER,
        maxBytes: Number.MAX_SAFE_INTEGER,
        execution: createCommandExecution(),
    });

    if (hashOnDisk !== hash) {
        throw new CommandError('conflict', 'The file has just changed, ask for the changes again');
    }

    return {
        row,
        content: bytes,
    };
}

/** The HTTP side of `SyncApi` from `senaev-utils/src/obsidianSync/SyncApi.ts`. */
export function registerSyncRoutes(server: Pick<FastifyInstance, 'addHook' | 'get'>, sources: SyncSources): void {
    const { index } = sources;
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

    server.get<{ Querystring: FileQuery }>('/obsidian-sync/files', async (request, reply) => {
        const { device, hash } = request.query;

        if (!isNonEmptyString(device)) {
            return sendBadRequest(reply, 'Query parameter "device" must be the name of the device');
        }

        if (!isNonEmptyString(hash)) {
            return sendBadRequest(reply, 'Query parameter "hash" must be the hash of the file');
        }

        try {
            const { row, content } = await readFileByHash(sources, hash);

            logger.info({
                device,
                ...row,
            }, '⬇️ Downloaded by a device');

            return reply.code(200).type('application/octet-stream').send(content);
        } catch (error) {
            logger.warn({
                err: error,
                device,
                hash,
            }, '⚠️ A device could not download a file');

            return sendError({
                reply,
                error,
                action: 'send a file to a device',
            });
        }
    });
}
