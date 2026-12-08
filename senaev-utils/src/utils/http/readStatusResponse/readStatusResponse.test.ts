import {
    describe, expect, test,
} from 'vitest';

import { readStatusResponse } from './readStatusResponse';

function reply(status: number, body: string): Response {
    return new Response(status === 204 ? null : body, { status });
}

describe('readStatusResponse', () => {
    test('returns the body of an ok reply, and {} for one without a JSON object', async () => {
        const replyResult3 = reply(200, '{"status":"ok","id":"a1"}');
        const statusResponse3 = await readStatusResponse(replyResult3);

        expect(statusResponse3).toEqual({
            status: 'ok',
            id: 'a1',
        });
        const replyResult = reply(204, '');
        const statusResponse = await readStatusResponse(replyResult);

        expect(statusResponse).toEqual({});
        const replyResult2 = reply(201, 'Created');
        const statusResponse2 = await readStatusResponse(replyResult2);

        expect(statusResponse2).toEqual({});
    });

    test('throws with the message of an error reply, also on HTTP 200', async () => {
        const replyResult2 = reply(400, '{"status":"error","message":"Invalid link"}');
        const statusResponse2 = readStatusResponse(replyResult2);

        await expect(statusResponse2).rejects.toThrow(/^Invalid link$/);
        const replyResult = reply(200, '{"status":"error","message":"No"}');
        const statusResponse = readStatusResponse(replyResult);

        await expect(statusResponse).rejects.toThrow(/^No$/);
    });

    test('throws with the HTTP status and text when there is no message', async () => {
        const replyResult2 = reply(500, 'Internal Server Error');
        const statusResponse2 = readStatusResponse(replyResult2);

        await expect(statusResponse2).rejects.toThrow('HTTP 500 Internal Server Error');
        const replyResult = reply(502, '{"status":"error"}');
        const statusResponse = readStatusResponse(replyResult);

        await expect(statusResponse).rejects.toThrow('HTTP 502');
    });
});
