import fastifyCors from '@fastify/cors';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { CommandError } from 'senaev-utils/src/commands/CommandError';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type { SyncConflictReport, SyncLastHandledChange } from 'senaev-utils/src/obsidianSync/SyncApi';
import { isSyncedFile, isSyncedFolder } from 'senaev-utils/src/obsidianSync/syncedPaths';
import { isUnsignedIntegerInString } from 'senaev-utils/src/types/Number/UnsignedIntegerInString';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import { MILLISECONDS_IN_SECOND } from 'senaev-utils/src/types/Time/const';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';
import type { UnixTimeMs } from 'senaev-utils/src/types/Time/UnixTimeMs';
import { abortableTimeout } from 'senaev-utils/src/utils/Abort/abortableTimeout/abortableTimeout';
import { isValidBearerAuthorizationHeader } from 'senaev-utils/src/utils/auth/bearerToken/bearerToken';
import type { Sha256Hash } from 'senaev-utils/src/utils/crypto/sha256/Sha256Hash';
import { deepEqual } from 'senaev-utils/src/utils/Object/deepEqual/deepEqual';
import { isNonEmptyString } from 'senaev-utils/src/utils/String/NonEmptyString/NonEmptyString';

import { logger } from '../logger';
import {
    type DeviceChange, type DeviceChangeTarget, saveDeviceChange,
} from '../sync-server/saveDeviceChange';
import type { ServerIndex, ServerIndexRow } from '../sync-server/ServerIndex';
import type {
    SyncMetrics, SyncRequestAction, SyncRequestResult,
} from '../sync-server/syncMetrics';
import type { VaultDeviceTimes, VaultFileManager } from '../vault-store/VaultFileManager';

import { parseConflictReport } from './parseConflictReport';
import { sendBadRequest } from './sendBadRequest';
import { sendError } from './sendError';

/** The pages of Obsidian on a computer and on Android. This is not a protection: other programs can send any origin. */
const OBSIDIAN_ORIGINS = [
    'app://obsidian.md',
    'http://localhost',
];
const LONGEST_WAIT: Milliseconds = 25 * MILLISECONDS_IN_SECOND;
const WRONG_CHANGE_QUERY = 'Query parameters must be "device", "path", "stateId" and "replacedVersion"';

type ChangesQuery = {
    device: string;
    /** `null` is a device that knows nothing yet. */
    after: SyncLastHandledChange | null;
};

type FileQuery = {
    device: string;
    hash: Sha256Hash;
};

/** What the device says about each change that it sends. */
type SentChangeQuery = DeviceChangeTarget & { device: string };

/** The contents of the file are the body. */
type SentFileQuery = {
    sentChange: SentChangeQuery;
    times: VaultDeviceTimes;
    /** `null` when the file is not the result of a conflict. */
    conflict: SyncConflictReport | null;
};

type SyncSources = {
    index: ServerIndex;
    files: Pick<
        VaultFileManager,
        'createFolder' | 'deleteFolder' | 'readPart' | 'runWithoutOtherWrites' | 'write' | 'writeFromDevice'
    >;
    metrics: Pick<SyncMetrics, 'recordConflict' | 'recordContact' | 'recordDelivery' | 'recordRequest' | 'recordWrongToken'>;
};

const SENT_ACTIONS: Record<DeviceChange['type'], SyncRequestAction> = {
    file: 'upload',
    folder: 'create_folder',
    deleted: 'delete',
};

const SAVED_MESSAGES: Record<DeviceChange['type'], string> = {
    file: '⬆️ Uploaded by a device',
    folder: '📁 Folder created by a device',
    deleted: '🗑️ Deleted by a device',
};

function parseChangesQuery(query: unknown): ChangesQuery | undefined {
    if (!isObject(query)) {
        return undefined;
    }

    const {
        device, stateId, since,
    } = query;

    if (!isNonEmptyString(device)) {
        return undefined;
    }

    if (stateId === undefined && since === undefined) {
        return {
            device,
            after: null,
        };
    }

    if (!isNonEmptyString(stateId) || !isUnsignedIntegerInString(since)) {
        return undefined;
    }

    return {
        device,
        after: {
            stateId,
            version: Number(since),
        },
    };
}

function parseFileQuery(query: unknown): FileQuery | undefined {
    if (!isObject(query)) {
        return undefined;
    }

    const { device, hash } = query;

    if (!isNonEmptyString(device) || !isNonEmptyString(hash)) {
        return undefined;
    }

    return {
        device,
        hash,
    };
}

function parseSentChangeQuery(query: unknown): SentChangeQuery | undefined {
    if (!isObject(query)) {
        return undefined;
    }

    const {
        device, path, stateId, replacedVersion,
    } = query;

    if (!isNonEmptyString(device) || !isNonEmptyString(path) || !isNonEmptyString(stateId)) {
        return undefined;
    }

    if (!isUnsignedIntegerInString(replacedVersion)) {
        return undefined;
    }

    return {
        device,
        path,
        stateId,
        replacedVersion: Number(replacedVersion),
    };
}

function parseSentFileQuery(query: unknown): SentFileQuery | undefined {
    const sentChange = parseSentChangeQuery(query);

    if (!isObject(query) || sentChange === undefined) {
        return undefined;
    }

    const { createdAt, modifiedAt } = query;
    const conflict = query.conflict === undefined ? null : parseConflictReport(query.conflict);

    if (!isUnsignedIntegerInString(createdAt) || !isUnsignedIntegerInString(modifiedAt) || conflict === undefined) {
        return undefined;
    }

    return {
        sentChange,
        times: {
            createdAt: Number(createdAt),
            modifiedAt: Number(modifiedAt),
        },
        conflict,
    };
}

function isSyncedChange(path: RelativePath, { type }: DeviceChange): boolean {
    if (type === 'folder') {
        return isSyncedFolder(path);
    }

    return isSyncedFile(path) || (type === 'deleted' && isSyncedFolder(path));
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
    modifiedAt: UnixTimeMs;
    content: Buffer;
}> {
    const row = index.getFileRowByHash(hash);

    if (row?.entry.type !== 'file') {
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
        modifiedAt: row.entry.modifiedAt,
        content: bytes,
    };
}

async function saveSentChange({
    reply, sources, query, change, conflict,
}: {
    reply: FastifyReply;
    sources: SyncSources;
    query: SentChangeQuery;
    change: DeviceChange;
    conflict: SyncConflictReport | null;
}): Promise<FastifyReply> {
    const { index, metrics } = sources;
    const { device, path } = query;
    const sent = {
        ...query,
        type: change.type,
    };
    const recordResult = (result: SyncRequestResult) => metrics.recordRequest({
        device,
        action: SENT_ACTIONS[change.type],
        result,
    });

    if (!isSyncedChange(path, change)) {
        recordResult('failed');
        logger.warn(sent, '⛔ Rejected a change from a device: this path does not sync');

        return sendBadRequest(reply, 'This path does not sync');
    }

    try {
        const response = await saveDeviceChange(sources, {
            ...query,
            change,
        });

        if (response.result === 'outdated') {
            recordResult('outdated');
            logger.info({
                ...sent,
                lastStateId: index.getLastChange().stateId,
                lastVersion: index.getRow(path)?.version ?? 0,
            }, '⛔ Rejected a change from a device: it has not seen the last version');

            return reply.code(409).send(response);
        }

        const savedRow = index.getRow(path);

        recordResult('done');
        logger.info({
            ...query,
            ...savedRow,
        }, SAVED_MESSAGES[change.type]);

        if (conflict !== null) {
            metrics.recordConflict(device, conflict.result);
            logger.info({
                device,
                ...savedRow,
                conflict,
            }, '🔀 Conflict resolved by a device');
        }

        return reply.code(200).send(response);
    } catch (error) {
        recordResult('failed');
        logger.warn({
            err: error,
            ...sent,
        }, '⚠️ Could not save a change from a device');

        return sendError({
            reply,
            error,
            action: 'save a change from a device',
        });
    }
}

/** The HTTP side of `SyncApi` from `senaev-utils/src/obsidianSync/SyncApi.ts`. */
export function registerSyncRoutes(server: Pick<FastifyInstance, 'register'>, { token, ...sources }: SyncSources & {
    /** It gives access to the whole vault from the internet. */
    token: string;
}): void {
    server.register(async (scope) => {
        await scope.register(fastifyCors, {
            origin: OBSIDIAN_ORIGINS,
            methods: [
                'GET',
                'PUT',
                'DELETE',
            ],
        });
        // After CORS, because a browser asks for the permission without the token. Before the body is read.
        scope.addHook('onRequest', (request, reply, done) => {
            if (isValidBearerAuthorizationHeader(request.headers.authorization, token)) {
                done();

                return;
            }

            sources.metrics.recordWrongToken();
            logger.warn({ method: request.method }, '⛔ Rejected a sync request with a wrong token');
            reply.code(401).send({
                status: 'error',
                message: 'The sync token is wrong',
            });
        });
        addRoutes(scope, sources);
    }, { prefix: '/obsidian-sync' });
}

function addRoutes(
    server: Pick<FastifyInstance, 'addContentTypeParser' | 'addHook' | 'delete' | 'get' | 'put'>,
    sources: SyncSources
): void {
    const { index, metrics } = sources;
    const closing = new AbortController();

    server.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_request, body, done) => {
        done(null, body);
    });

    // Otherwise the server waits for the waiting devices before it closes.
    server.addHook('preClose', (done) => {
        closing.abort();
        done();
    });

    server.get('/changes', (request, reply) => {
        const query = parseChangesQuery(request.query);

        if (query === undefined) {
            return sendBadRequest(reply, 'Query parameters must be "device", and "stateId" with "since" unless the device knows nothing yet');
        }

        const { device, after } = query;
        const result = index.getChanges(after);

        metrics.recordContact(device);

        for (const { path } of result.changes) {
            logger.info({
                device,
                ...index.getRow(path),
            }, '📋 Change listed to a device');
        }

        return reply.code(200).send(result);
    });

    server.get('/wait-for-next-change', async (request, reply) => {
        const query = parseChangesQuery(request.query);

        if (!query?.after) {
            return sendBadRequest(reply, 'Query parameters must be "device", "stateId" and "since"');
        }

        const { device, after } = query;
        const disconnected = new AbortController();

        metrics.recordContact(device);
        reply.raw.on('close', () => disconnected.abort());

        const lastChange = index.getLastChange();

        if (deepEqual(lastChange, after)) {
            const signal = AbortSignal.any([
                closing.signal,
                disconnected.signal,
            ]);

            await waitForNextChange(index, signal);
        }

        if (closing.signal.aborted) {
            // Otherwise the connection stays open for the next request and holds back the closing.
            reply.header('connection', 'close');
        }

        return reply.code(200).send({ status: 'success' });
    });

    server.get('/files', async (request, reply) => {
        const query = parseFileQuery(request.query);

        if (query === undefined) {
            return sendBadRequest(reply, 'Query parameters must be "device" and "hash"');
        }

        const { device, hash } = query;
        const recordDownload = (result: SyncRequestResult) => metrics.recordRequest({
            device,
            action: 'download',
            result,
        });

        try {
            const {
                row, modifiedAt, content,
            } = await readFileByHash(sources, hash);

            recordDownload('done');
            metrics.recordDelivery(device, modifiedAt);
            logger.info({
                device,
                ...row,
            }, '⬇️ Downloaded by a device');

            return reply.code(200).type('application/octet-stream').send(content);
        } catch (error) {
            recordDownload('failed');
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

    server.put('/files', {
        // The owner wants no limit of the file size.
        bodyLimit: Number.MAX_SAFE_INTEGER,
    }, (request, reply) => {
        const { body: content } = request;
        const query = parseSentFileQuery(request.query);

        if (query === undefined) {
            return sendBadRequest(reply, 'Query parameters must be "device", "path", "stateId", "replacedVersion", "createdAt" and "modifiedAt", and "conflict" after a conflict');
        }

        if (!Buffer.isBuffer(content)) {
            return sendBadRequest(reply, 'The body must be the contents of the file as application/octet-stream');
        }

        return saveSentChange({
            reply,
            sources,
            query: query.sentChange,
            change: {
                type: 'file',
                content,
                times: query.times,
            },
            conflict: query.conflict,
        });
    });

    server.put('/folders', (request, reply) => {
        const query = parseSentChangeQuery(request.query);

        if (query === undefined) {
            return sendBadRequest(reply, WRONG_CHANGE_QUERY);
        }

        return saveSentChange({
            reply,
            sources,
            query,
            change: { type: 'folder' },
            conflict: null,
        });
    });

    // The index knows whether a file or a folder is at the path.
    server.delete('/files', (request, reply) => {
        const query = parseSentChangeQuery(request.query);

        if (query === undefined) {
            return sendBadRequest(reply, WRONG_CHANGE_QUERY);
        }

        return saveSentChange({
            reply,
            sources,
            query,
            change: { type: 'deleted' },
            conflict: null,
        });
    });
}
