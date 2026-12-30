import type { FastifyInstance } from 'fastify';
import { CommandError } from 'senaev-utils/src/commands/CommandError';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type { SyncChanges, SyncLastHandledChange } from 'senaev-utils/src/obsidianSync/SyncApi';
import { isSyncedFile } from 'senaev-utils/src/obsidianSync/syncedPaths';
import { isUnsignedIntegerInString } from 'senaev-utils/src/types/Number/UnsignedIntegerInString';
import { MILLISECONDS_IN_SECOND } from 'senaev-utils/src/types/Time/const';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';
import { abortableTimeout } from 'senaev-utils/src/utils/Abort/abortableTimeout/abortableTimeout';
import type { Sha256Hash } from 'senaev-utils/src/utils/crypto/sha256/Sha256Hash';
import { isNonEmptyString } from 'senaev-utils/src/utils/String/NonEmptyString/NonEmptyString';

import { logger } from '../logger';
import { type DeviceFile, saveDeviceFile } from '../sync-server/saveDeviceFile';
import type { ServerIndex, ServerIndexRow } from '../sync-server/ServerIndex';
import type { VaultFileManager } from '../vault-store/VaultFileManager';

import { sendBadRequest } from './sendBadRequest';
import { sendError } from './sendError';

const LONGEST_WAIT: Milliseconds = 25 * MILLISECONDS_IN_SECOND;

type ChangesQuery = {
    device: string;
    /** `null` is a device that knows nothing yet. */
    after: SyncLastHandledChange | null;
};

type FileQuery = {
    device: string;
    hash: Sha256Hash;
};

/** The contents of the file are the body. */
type SentFileQuery = {
    device: string;
    sentFile: Omit<DeviceFile, 'content'>;
};

type SyncSources = {
    index: ServerIndex;
    files: Pick<VaultFileManager, 'readPart' | 'runWithoutOtherWrites' | 'writeFromDevice'>;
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

function parseSentFileQuery(query: unknown): SentFileQuery | undefined {
    if (!isObject(query)) {
        return undefined;
    }

    const {
        device, path, stateId, replacedVersion, createdAt, modifiedAt,
    } = query;

    if (!isNonEmptyString(device) || !isNonEmptyString(path) || !isNonEmptyString(stateId)) {
        return undefined;
    }

    const numbers = [
        replacedVersion,
        createdAt,
        modifiedAt,
    ];

    if (!numbers.every(isUnsignedIntegerInString)) {
        return undefined;
    }

    return {
        device,
        sentFile: {
            path,
            stateId,
            replacedVersion: Number(replacedVersion),
            times: {
                createdAt: Number(createdAt),
                modifiedAt: Number(modifiedAt),
            },
        },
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
export function registerSyncRoutes(
    server: Pick<FastifyInstance, 'addContentTypeParser' | 'addHook' | 'get' | 'put'>,
    sources: SyncSources
): void {
    const { index } = sources;
    const closing = new AbortController();

    server.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_request, body, done) => {
        done(null, body);
    });

    // Otherwise the server waits for the waiting devices before it closes.
    server.addHook('preClose', (done) => {
        closing.abort();
        done();
    });

    server.get('/obsidian-sync/changes', async (request, reply) => {
        const query = parseChangesQuery(request.query);

        if (query === undefined) {
            return sendBadRequest(reply, 'Query parameters must be "device", and "stateId" with "since" unless the device knows nothing yet');
        }

        const { device, after } = query;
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

    server.get('/obsidian-sync/files', async (request, reply) => {
        const query = parseFileQuery(request.query);

        if (query === undefined) {
            return sendBadRequest(reply, 'Query parameters must be "device" and "hash"');
        }

        const { device, hash } = query;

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

    server.put('/obsidian-sync/files', {
        // The owner wants no limit of the file size.
        bodyLimit: Number.MAX_SAFE_INTEGER,
    }, async (request, reply) => {
        const { body: content } = request;
        const query = parseSentFileQuery(request.query);

        if (query === undefined) {
            return sendBadRequest(reply, 'Query parameters must be "device", "path", "stateId", "replacedVersion", "createdAt" and "modifiedAt"');
        }

        if (!Buffer.isBuffer(content)) {
            return sendBadRequest(reply, 'The body must be the contents of the file as application/octet-stream');
        }

        const { device, sentFile } = query;
        const {
            path, stateId, replacedVersion,
        } = sentFile;
        const sent = {
            device,
            path,
            stateId,
            replacedVersion,
        };

        if (!isSyncedFile(path)) {
            logger.warn(sent, '⛔ Rejected a file from a device: this path does not sync');

            return sendBadRequest(reply, 'This path does not sync');
        }

        try {
            const response = await saveDeviceFile(sources, {
                ...sentFile,
                content,
            });

            if (response.result === 'outdated') {
                logger.info({
                    ...sent,
                    lastStateId: index.getLastChange().stateId,
                    lastVersion: index.getRow(path)?.version ?? 0,
                }, '⛔ Rejected a file from a device: it has not seen the last version');

                return reply.code(409).send(response);
            }

            logger.info({
                ...sent,
                ...index.getRow(path),
            }, '⬆️ Uploaded by a device');

            return reply.code(200).send(response);
        } catch (error) {
            logger.warn({
                err: error,
                ...sent,
            }, '⚠️ A device could not upload a file');

            return sendError({
                reply,
                error,
                action: 'save a file from a device',
            });
        }
    });
}
