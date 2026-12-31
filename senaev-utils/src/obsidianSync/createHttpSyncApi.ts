import { readStatusResponse } from '../utils/http/readStatusResponse/readStatusResponse';
import { parseJsonObject } from '../utils/Object/parseJsonObject/parseJsonObject';
import { isUnsignedInteger } from '../types/Number/UnsignedInteger';

import { parseSyncChanges } from './parseSyncChanges';
import type {
    SyncApi, SyncWriteRequest, SyncWriteResponse,
} from './SyncApi';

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
    /** Obsidian needs its own `requestUrl` here: the server does not allow requests from the page of the app. */
    send: (request: SyncHttpRequest) => Promise<Response>;
}): SyncApi {
    return {
        getChanges: async (after) => {
            const known = after && {
                stateId: after.stateId,
                since: String(after.version),
            };
            const response = await send({
                method: 'GET',
                url: createUrl('changes', {
                    device,
                    ...known,
                }),
                content: null,
            });
            const body = await readStatusResponse(response);
            const changes = parseSyncChanges(body);

            if (changes === undefined) {
                throw new Error('The server sent a wrong list of changes');
            }

            return changes;
        },
        waitForNextChange: async ({ stateId, version }) => {
            const response = await send({
                method: 'GET',
                url: createUrl('wait-for-next-change', {
                    device,
                    stateId,
                    since: String(version),
                }),
                content: null,
            });

            await readStatusResponse(response);
        },
        readContent: async (hash) => {
            const response = await send({
                method: 'GET',
                url: createUrl('files', {
                    device,
                    hash,
                }),
                content: null,
            });

            if (!response.ok) {
                // It throws the message of the server.
                await readStatusResponse(response);
            }

            const buffer = await response.arrayBuffer();

            return new Uint8Array(buffer);
        },
        write: async (request) => {
            const httpRequest = createWriteRequest(device, request);
            const response = await send(httpRequest);

            return readWriteResponse(response);
        },
    };
}
