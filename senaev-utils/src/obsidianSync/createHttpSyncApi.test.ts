import {
    describe, expect, it,
} from 'vitest';

import { createHttpSyncApi } from './createHttpSyncApi';
import type { SyncApi, SyncWriteRequest } from './SyncApi';

const DELETION: SyncWriteRequest = {
    path: 'note.md',
    stateId: 'state',
    replacedVersion: 1,
    change: { type: 'deleted' },
};

function createApi(status: number, body: string): SyncApi {
    return createHttpSyncApi({
        device: 'phone',
        send: () => Promise.resolve(new Response(body, { status })),
    });
}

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

    it('rejects a damaged file', async () => {
        const content = createApi(200, 'half of the fi').readContent('00');

        await expect(content).rejects.toThrow('The downloaded file is damaged');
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
});
