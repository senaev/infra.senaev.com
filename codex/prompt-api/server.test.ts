import {
    describe, expect, it,
} from 'vitest';

import type {
    PromptRequest, PromptResult, PromptRunner,
} from './runCodex';
import { createPromptApiServer, type PromptRunLock } from './server';

const RESULT: PromptResult = {
    result: '☀️ Sunny, 12–21 °C',
    isError: false,
    durationMs: 1000,
    numTurns: 2,
};

const MAX_TIMEOUT_MS = 60_000;

function createServer(runPrompt: PromptRunner, lock: PromptRunLock = { running: false }) {
    return createPromptApiServer({
        runPrompt,
        lock,
        maxTimeoutMs: MAX_TIMEOUT_MS,
    });
}

describe('createPromptApiServer', () => {
    it('answers the health check', async () => {
        const server = createServer(() => Promise.resolve(RESULT));
        const response = await server.inject({ url: '/health' });

        expect(response.statusCode).toBe(200);
    });

    it('runs the prompt and returns its result', async () => {
        const requests: PromptRequest[] = [];
        const server = createServer((request) => {
            requests.push(request);

            return Promise.resolve(RESULT);
        });
        const response = await server.inject({
            method: 'POST',
            url: '/run',
            payload: { prompt: 'Weather in Madrid?' },
        });

        expect(response.statusCode).toBe(200);
        const body = response.json();

        expect(body).toEqual({
            status: 'ok',
            ...RESULT,
        });
        expect(requests).toEqual([
            {
                prompt: 'Weather in Madrid?',
                model: undefined,
                reasoningEffort: undefined,
                timeoutMs: undefined,
                withoutTools: false,
            },
        ]);
    });

    it('passes the model, the reasoning effort and the time limit of the request', async () => {
        const requests: PromptRequest[] = [];
        const server = createServer((request) => {
            requests.push(request);

            return Promise.resolve(RESULT);
        });
        const response = await server.inject({
            method: 'POST',
            url: '/run',
            payload: {
                prompt: 'x',
                model: 'gpt-6-luna',
                reasoningEffort: 'low',
                timeoutMs: 30_000,
                withoutTools: true,
            },
        });

        expect(response.statusCode).toBe(200);
        expect(requests).toEqual([
            {
                prompt: 'x',
                model: 'gpt-6-luna',
                reasoningEffort: 'low',
                timeoutMs: 30_000,
                withoutTools: true,
            },
        ]);
    });

    it.each([
        { text: 'x' },
        {
            prompt: 'x',
            model: '--dangerously-skip-permissions',
        },
        {
            prompt: 'x',
            model: 'gpt-6-luna gpt-6-sol',
        },
        {
            prompt: 'x',
            reasoningEffort: 'low" model="other',
        },
        {
            prompt: 'x',
            timeoutMs: 500,
        },
        {
            prompt: 'x',
            withoutTools: 'yes',
        },
        {
            prompt: 'x',
            timeoutMs: MAX_TIMEOUT_MS + 1,
        },
        {
            prompt: 'x',
            timeoutMs: 1500.5,
        },
    ])('rejects the request %j', async (payload) => {
        const server = createServer(() => Promise.resolve(RESULT));
        const response = await server.inject({
            method: 'POST',
            url: '/run',
            payload,
        });

        expect(response.statusCode).toBe(400);
    });

    it('runs one prompt at a time for all servers that share the lock', async () => {
        let finish: (result: PromptResult) => void = () => {};
        const lock = { running: false };
        const server = createServer(() => new Promise((resolve) => {
            finish = resolve;
        }), lock);
        const otherServer = createServer(() => Promise.resolve(RESULT), lock);
        const first = server.inject({
            method: 'POST',
            url: '/run',
            payload: { prompt: 'first' },
        });

        // Wait until the first request is inside the handler.
        await new Promise((resolve) => setImmediate(resolve));
        const second = await server.inject({
            method: 'POST',
            url: '/run',
            payload: { prompt: 'second' },
        });
        const fromOtherServer = await otherServer.inject({
            method: 'POST',
            url: '/run',
            payload: { prompt: 'third' },
        });

        expect(second.statusCode).toBe(409);
        expect(fromOtherServer.statusCode).toBe(409);
        finish(RESULT);
        expect((await first).statusCode).toBe(200);
        expect(lock.running).toBe(false);
    });

    it('answers 502 when the run fails or ends with an error', async () => {
        const failing = createServer(() => Promise.reject(new Error('spawn codex ENOENT')));
        const failed = await failing.inject({
            method: 'POST',
            url: '/run',
            payload: { prompt: 'x' },
        });

        expect(failed.statusCode).toBe(502);
        const body = failed.json();

        expect(body).toEqual({
            status: 'error',
            message: 'spawn codex ENOENT',
        });

        const erroring = createServer(() => Promise.resolve({
            ...RESULT,
            isError: true,
        }));

        expect((await erroring.inject({
            method: 'POST',
            url: '/run',
            payload: { prompt: 'x' },
        })).statusCode).toBe(502);
    });
});
