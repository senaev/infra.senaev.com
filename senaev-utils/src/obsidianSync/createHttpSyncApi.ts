import { MILLISECONDS_IN_MINUTE, MILLISECONDS_IN_SECOND } from '../types/Time/const';
import type { Milliseconds } from '../types/Time/Milliseconds';
import { createAbortSignalWithTimeout } from '../utils/Abort/createAbortSignalWithTimeout/createAbortSignalWithTimeout';
import { readStatusResponse } from '../utils/http/readStatusResponse/readStatusResponse';
import { parseJsonObject } from '../utils/Object/parseJsonObject/parseJsonObject';
import { isUnsignedInteger } from '../types/Number/UnsignedInteger';

import { parseSyncChanges } from './parseSyncChanges';
import type {
    SyncApi, SyncWriteRequest, SyncWriteResponse,
} from './SyncApi';

// A phone that changes the network can lose an answer without an error, and would wait for it forever.
/** Longer than the 25 seconds that the server holds the waiting request. */
const ANSWER_TIMEOUT: Milliseconds = 40 * MILLISECONDS_IN_SECOND;
/** A big file needs long on a slow connection. */
const FILE_TIMEOUT: Milliseconds = 10 * MILLISECONDS_IN_MINUTE;

export type SyncHttpRequest = {
    method: 'GET' | 'PUT' | 'DELETE';
    /** Without the address of the server, e.g. `/obsidian-sync/changes?device=phone`. */
    url: string;
    /** `null` is a request without a body. */
    content: ArrayBuffer | null;
};

function createUrl(name: 'changes' | 'wait-for-next-change' | 'files' | 'folders', query: Record<string, string>): string {
    const parameters = new URLSearchParams(query);

    return `/obsidian-sync/${name}?${parameters}`;
}

function createWriteRequest(device: string, {
    path, stateId, replacedVersion, change,
}: SyncWriteRequest): SyncHttpRequest {
    const query = {
        device,
        path,
        stateId,
        replacedVersion: String(replacedVersion),
    };

    if (change.type === 'folder') {
        return {
            method: 'PUT',
            url: createUrl('folders', query),
            content: null,
        };
    }

    if (change.type === 'deleted') {
        return {
            method: 'DELETE',
            url: createUrl('files', query),
            content: null,
        };
    }

    const {
        file, content, conflict,
    } = change;

    return {
        method: 'PUT',
        url: createUrl('files', {
            ...query,
            createdAt: String(file.createdAt),
            modifiedAt: String(file.modifiedAt),
            ...conflict && { conflict: JSON.stringify(conflict) },
        }),
        content: new Uint8Array(content).buffer,
    };
}

async function readWriteResponse(response: Response): Promise<SyncWriteResponse> {
    if (response.status === 409) {
        const text = await response.clone().text();

        // The server answers 409 to other errors too.
        if (parseJsonObject(text)?.result === 'outdated') {
            return { result: 'outdated' };
        }
    }

    const { result, version } = await readStatusResponse(response);

    if (result !== 'saved' || !isUnsignedInteger(version)) {
        throw new Error('The server sent a wrong answer to a change');
    }

    return {
        result,
        version,
    };
}

/** The server routes are in `obsidian-sync/src/server/registerSyncRoutes.ts`. */
export function createHttpSyncApi({ device, send }: {
    /** The name of this device in the logs and the metrics of the server. */
    device: string;
    send: (request: SyncHttpRequest, signal: AbortSignal) => Promise<Response>;
}): SyncApi {
    return {
        getChanges: async (after) => {
            const known = after && {
                stateId: after.stateId,
                since: String(after.version),
            };
            const signal = createAbortSignalWithTimeout(ANSWER_TIMEOUT);
            const response = await send({
                method: 'GET',
                url: createUrl('changes', {
                    device,
                    ...known,
                }),
                content: null,
            }, signal);
            const body = await readStatusResponse(response);
            const changes = parseSyncChanges(body);

            if (changes === undefined) {
                throw new Error('The server sent a wrong list of changes');
            }

            return changes;
        },
        waitForNextChange: async ({ stateId, version }, signal) => {
            const signalWithTimeout = createAbortSignalWithTimeout(ANSWER_TIMEOUT, signal);

            try {
                const response = await send({
                    method: 'GET',
                    url: createUrl('wait-for-next-change', {
                        device,
                        stateId,
                        since: String(version),
                    }),
                    content: null,
                }, signalWithTimeout);

                await readStatusResponse(response);
            } catch (error) {
                if (!signal.aborted) {
                    throw error;
                }
            }
        },
        readContent: async (hash) => {
            const signal = createAbortSignalWithTimeout(FILE_TIMEOUT);
            const response = await send({
                method: 'GET',
                url: createUrl('files', {
                    device,
                    hash,
                }),
                content: null,
            }, signal);

            if (!response.ok) {
                // It throws the message of the server.
                await readStatusResponse(response);
            }

            const buffer = await response.arrayBuffer();

            return new Uint8Array(buffer);
        },
        write: async (request) => {
            const httpRequest = createWriteRequest(device, request);
            const timeout = httpRequest.content === null ? ANSWER_TIMEOUT : FILE_TIMEOUT;
            const signal = createAbortSignalWithTimeout(timeout);
            const response = await send(httpRequest, signal);

            return readWriteResponse(response);
        },
    };
}
