import { once } from 'node:events';

import {
    afterEach, describe, expect, it, vi,
} from 'vitest';

import type { Milliseconds } from '../types/Time/Milliseconds';

import { createHttpSyncApi } from './createHttpSyncApi';
import type {
    SyncApi, SyncLastHandledChange, SyncWriteRequest,
} from './SyncApi';

const LAST_CHANGE: SyncLastHandledChange = {
    stateId: 'state',
    version: 1,
};

const DELETION: SyncWriteRequest = {
    path: 'note.md',
    stateId: 'state',
    replacedVersion: 1,
    change: { type: 'deleted' },
};

const UPLOAD: SyncWriteRequest = {
    ...DELETION,
    change: {
        type: 'file',
        file: {
            type: 'file',
            hash: '00',
            createdAt: 0,
            modifiedAt: 0,
        },
        content: new Uint8Array(),
        conflict: null,
    },
};

function createApi(status: number, body: string): SyncApi {
    return createHttpSyncApi({
        device: 'phone',
        send: () => Promise.resolve(new Response(body, { status })),
    });
}

function createApiWithoutAnswers(): SyncApi {
    return createHttpSyncApi({
        device: 'phone',
        send: async (_request, signal) => {
            await once(signal, 'abort');
            throw signal.reason;
        },
    });
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe('createHttpSyncApi', () => {
    it('does not take another error with the status 409 for an outdated change', async () => {
        const outdatedApi = createApi(409, '{"result":"outdated"}');
        const failingApi = createApi(409, '{"status":"error","code":"conflict","message":"The file is busy"}');
        const outdated = await outdatedApi.write(DELETION);
        const failing = failingApi.write(DELETION);

        expect(outdated).toEqual({ result: 'outdated' });
        await expect(failing).rejects.toThrow('The file is busy');
    });

    it('fails with the message of the server', async () => {
        const content = createApi(404, '{"status":"error","message":"No file has this hash now"}').readContent('00');

        await expect(content).rejects.toThrow('No file has this hash now');
    });

    it.each([
        '',
        '<html>Login</html>',
        '{"changes":[]}',
        '{"lastChange":{"stateId":"state","version":-1},"changes":[]}',
        '{"lastChange":{"stateId":"state","version":1},"changes":[{"path":"a","version":1,"entry":{"type":"link"}}]}',
        '{"lastChange":{"stateId":"state","version":1},"changes":[{"path":"a","version":1,"entry":{"type":"file","hash":"00"}}]}',
        '{"lastChange":{"stateId":"state","version":1},"changes":[{"path":"","version":1,"entry":{"type":"folder"}}]}',
    ])('rejects a wrong list of changes: %s', async (body) => {
        const changes = createApi(200, body).getChanges(null);

        await expect(changes).rejects.toThrow('The server sent a wrong list of changes');
    });

    it('rejects a wrong answer to a change', async () => {
        const response = createApi(200, '{"result":"saved"}').write(DELETION);

        await expect(response).rejects.toThrow('The server sent a wrong answer to a change');
    });

    it.each<[string, Milliseconds, (api: SyncApi) => Promise<unknown>]>([
        [
            'the list of changes',
            40_000,
            (api) => api.getChanges(null),
        ],
        [
            'the waiting request',
            40_000,
            (api) => api.waitForNextChange(LAST_CHANGE, new AbortController().signal),
        ],
        [
            'a deletion',
            40_000,
            (api) => api.write(DELETION),
        ],
        [
            'a download',
            600_000,
            (api) => api.readContent('00'),
        ],
        [
            'an upload',
            600_000,
            (api) => api.write(UPLOAD),
        ],
    ])('gives up when the answer is lost: %s', async (_name, expectedTimeout, callApi) => {
        const timeout = new AbortController();
        // `AbortSignal.timeout` does not use the timers that fake timers replace.
        const createTimeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal);
        const api = createApiWithoutAnswers();
        const answer = callApi(api);

        timeout.abort(new Error('No answer'));

        await expect(answer).rejects.toThrow('No answer');
        expect(createTimeout).toHaveBeenCalledWith(expectedTimeout);
    });

    it('ends the waiting without an error when the device cancels it', async () => {
        const cancel = new AbortController();
        const waiting = createApiWithoutAnswers().waitForNextChange(LAST_CHANGE, cancel.signal);

        cancel.abort();

        await expect(waiting).resolves.toBeUndefined();
    });
});
