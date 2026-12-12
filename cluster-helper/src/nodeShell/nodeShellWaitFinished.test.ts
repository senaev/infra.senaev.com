import Fastify, { type FastifyInstance } from 'fastify';
import {
    afterEach, beforeEach, describe, expect, it, type Mock, vi,
} from 'vitest';

import type { NodeCommandRequests } from './nodeCommandRequests';
import {
    NODE_SHELL_WAIT_FINISHED_PATH, nodeShellWaitFinished, WAIT_FINISHED_TIMEOUT_MS,
} from './nodeShellWaitFinished';

const MCP_DOMAIN = 'mcp.example.com';
const REQUEST_ID = '3f2b8c1e-5a47-4d0e-9b6a-1c2d3e4f5a6b';

type Status = Awaited<ReturnType<NodeCommandRequests['status']>>['status'];

let server: FastifyInstance;
let status: Mock<NodeCommandRequests['status']>;

function answer(type: Status['type']): Awaited<ReturnType<NodeCommandRequests['status']>> {
    return {
        requestId: REQUEST_ID,
        status: { type },
    } as Awaited<ReturnType<NodeCommandRequests['status']>>;
}

/** inject reaches the handler on real ticks, which fake timers do not move. */
async function untilStatusCalled(): Promise<void> {
    while (status.mock.calls.length === 0) {
        await new Promise((resolve) => {
            setImmediate(resolve);
        });
    }
}

function waitFinished(body: unknown, host = MCP_DOMAIN) {
    return server.inject({
        method: 'POST',
        url: NODE_SHELL_WAIT_FINISHED_PATH,
        headers: { host },
        payload: body as object,
    });
}

beforeEach(async () => {
    vi.useFakeTimers({
        toFake: [
            'setTimeout',
            'clearTimeout',
            'Date',
        ],
    });
    status = vi.fn<NodeCommandRequests['status']>();
    server = Fastify();
    await server.register(nodeShellWaitFinished, {
        requests: { status },
        mcpDomain: MCP_DOMAIN,
    });
});

afterEach(async () => {
    await server.close();
    vi.useRealTimers();
});

describe('nodeShellWaitFinished', () => {
    it('answers finished: true, and nothing else, once the command completed', async () => {
        const completed = answer('completed');

        status.mockResolvedValue(completed);

        const response = await waitFinished({ requestId: REQUEST_ID });
        const body = response.json();
        const anyWaitSeconds = expect.any(Number);

        expect(response.statusCode).toBe(200);
        expect(body).toEqual({ finished: true });
        expect(response.headers['cache-control']).toBe('no-store');
        expect(status).toHaveBeenCalledWith(REQUEST_ID, anyWaitSeconds);
    });

    it('keeps waiting through status changes until the command completes', async () => {
        const pending = answer('pending_approval');
        const running = answer('execution');
        const completed = answer('completed');

        status
            .mockResolvedValueOnce(pending)
            .mockResolvedValueOnce(running)
            .mockResolvedValueOnce(completed);

        const response = await waitFinished({ requestId: REQUEST_ID });
        const body = response.json();

        expect(body).toEqual({ finished: true });
        expect(status).toHaveBeenCalledTimes(3);
    });

    it('answers finished: false when time runs out', async () => {
        const running = answer('execution');

        status.mockImplementation(async () => {
            await new Promise((resolve) => {
                setTimeout(resolve, 50);
            });

            return running;
        });

        const pendingResponse = waitFinished({ requestId: REQUEST_ID });

        await untilStatusCalled();
        await vi.advanceTimersByTimeAsync(WAIT_FINISHED_TIMEOUT_MS + 50);

        const response = await pendingResponse;
        const body = response.json();

        expect(body).toEqual({ finished: false });
    });

    it('answers an unknown request like a running one, after the same wait', async () => {
        const unknown = answer('not_found');

        status.mockResolvedValue(unknown);

        let settled = false;
        const pendingResponse = waitFinished({ requestId: REQUEST_ID }).then((result) => {
            settled = true;

            return result;
        });

        await untilStatusCalled();
        await vi.advanceTimersByTimeAsync(WAIT_FINISHED_TIMEOUT_MS - 1);
        expect(settled).toBe(false);

        await vi.advanceTimersByTimeAsync(1);

        const response = await pendingResponse;
        const body = response.json();

        expect(body).toEqual({ finished: false });
        expect(status).toHaveBeenCalledTimes(1);
    });

    it.each([
        [
            'an empty object',
            {},
        ],
        [
            'an ID that is not a string',
            { requestId: 42 },
        ],
        [
            'an ID with unsafe characters',
            { requestId: '../etc/passwd' },
        ],
        [
            'an empty ID',
            { requestId: '' },
        ],
        [
            'an extra key',
            {
                requestId: REQUEST_ID,
                waitSeconds: 5,
            },
        ],
        [
            'an array',
            [REQUEST_ID],
        ],
    ])('rejects %s without asking for the status', async (_name, body) => {
        const response = await waitFinished(body);

        expect(response.statusCode).toBe(400);
        expect(status).not.toHaveBeenCalled();
    });

    it('rejects a body that is too large', async () => {
        const response = await waitFinished({ requestId: 'a'.repeat(5000) });

        expect(response.statusCode).toBe(413);
        expect(status).not.toHaveBeenCalled();
    });

    it('is served only on the MCP domain', async () => {
        const response = await waitFinished({ requestId: REQUEST_ID }, 'api.example.com');

        expect(response.statusCode).toBe(404);
        expect(status).not.toHaveBeenCalled();
    });

    it('does not accept the ID in the URL', async () => {
        const response = await server.inject({
            method: 'GET',
            url: `${NODE_SHELL_WAIT_FINISHED_PATH}/${REQUEST_ID}`,
            headers: { host: MCP_DOMAIN },
        });

        expect(response.statusCode).toBe(404);
        expect(status).not.toHaveBeenCalled();
    });
});
