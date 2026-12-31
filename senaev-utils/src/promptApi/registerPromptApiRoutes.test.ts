import Fastify from 'fastify';
import pino from 'pino';
import {
    describe, expect, it,
} from 'vitest';

import type { JsonObject } from '../types/Object/JsonObject';

import {
    MAX_PROMPT_LENGTH, type PromptApiRequest, type PromptRunner, type PromptRunResult,
} from './promptApiContract';
import { registerPromptApiRoutes } from './registerPromptApiRoutes';

const SESSION_ID = '98c99010-0d60-436d-b52a-4b126a0b7fd3';

/** The fields of a request whose body has only the prompt. */
const DEFAULTS: Omit<PromptApiRequest, 'prompt'> = {
    jsonSchema: undefined,
    sessionId: undefined,
    model: undefined,
    reasoningEffort: undefined,
    toolsEnabled: true,
};

const RESULT: PromptRunResult = {
    result: '☀️ Sunny, 12–21 °C',
    isError: false,
    durationMs: 1000,
    numTurns: 2,
    costUsd: 0.01,
};

function createPromptApiServer(runPrompt: PromptRunner) {
    const server = Fastify();

    registerPromptApiRoutes({
        server,
        runPrompt,
        logger: pino({ enabled: false }),
    });

    return server;
}

function createRecordingServer() {
    const requests: PromptApiRequest[] = [];
    const server = createPromptApiServer((request) => {
        requests.push(request);

        return Promise.resolve(RESULT);
    });

    return {
        requests,
        server,
    };
}

describe('registerPromptApiRoutes', () => {
    it('runs the prompt and returns its result', async () => {
        const { requests, server } = createRecordingServer();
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
                ...DEFAULTS,
            },
        ]);
    });

    it('passes the session to add the prompt to', async () => {
        const { requests, server } = createRecordingServer();
        const response = await server.inject({
            method: 'POST',
            url: '/run',
            payload: {
                prompt: 'PR #1 was merged',
                sessionId: SESSION_ID,
            },
        });

        expect(response.statusCode).toBe(200);
        expect(requests).toEqual([
            {
                prompt: 'PR #1 was merged',
                ...DEFAULTS,
                sessionId: SESSION_ID,
            },
        ]);
    });

    it('passes the JSON Schema of the answer', async () => {
        const { requests, server } = createRecordingServer();
        const response = await server.inject({
            method: 'POST',
            url: '/run',
            payload: {
                prompt: 'x',
                jsonSchema: { type: 'object' },
            },
        });

        expect(response.statusCode).toBe(200);
        expect(requests).toEqual([
            {
                prompt: 'x',
                ...DEFAULTS,
                jsonSchema: { type: 'object' },
            },
        ]);
    });

    it('passes the model, the reasoning effort and whether tools are enabled', async () => {
        const { requests, server } = createRecordingServer();
        const response = await server.inject({
            method: 'POST',
            url: '/run',
            payload: {
                prompt: 'x',
                model: 'claude-haiku-4-5[1m]',
                reasoningEffort: 'low',
                toolsEnabled: false,
            },
        });

        expect(response.statusCode).toBe(200);
        expect(requests).toEqual([
            {
                prompt: 'x',
                ...DEFAULTS,
                model: 'claude-haiku-4-5[1m]',
                reasoningEffort: 'low',
                toolsEnabled: false,
            },
        ]);
    });

    it('leaves out a cost that the runner does not report', async () => {
        const server = createPromptApiServer(() => Promise.resolve({
            ...RESULT,
            costUsd: undefined,
        }));
        const response = await server.inject({
            method: 'POST',
            url: '/run',
            payload: { prompt: 'x' },
        });
        const body = response.json<JsonObject>();

        expect(body).not.toHaveProperty('costUsd');
    });

    it('rejects a request with a bad prompt or a schema that is not an object', async () => {
        const { requests, server } = createRecordingServer();
        const payloads = [
            { text: 'x' },
            { prompt: ' ' },
            { prompt: 'x'.repeat(MAX_PROMPT_LENGTH + 1) },
            {
                prompt: 'x',
                jsonSchema: 'object',
            },
            {
                prompt: 'x',
                sessionId: '--dangerously-skip-permissions',
            },
            {
                prompt: 'x',
                model: '--dangerously-skip-permissions',
            },
            {
                prompt: 'x',
                model: 'haiku sonnet',
            },
            {
                prompt: 'x',
                reasoningEffort: 'extreme',
            },
            {
                prompt: 'x',
                toolsEnabled: 'yes',
            },
        ];
        const statusCodes: number[] = [];

        for (const payload of payloads) {
            const response = await server.inject({
                method: 'POST',
                url: '/run',
                payload,
            });

            statusCodes.push(response.statusCode);
        }

        const badRequests = payloads.map(() => 400);

        expect(statusCodes).toEqual(badRequests);
        expect(requests).toEqual([]);
    });

    it('runs one prompt at a time', async () => {
        let finish: (result: PromptRunResult) => void = () => {};
        const server = createPromptApiServer(() => new Promise((resolve) => {
            finish = resolve;
        }));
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

        expect(second.statusCode).toBe(409);
        finish(RESULT);
        expect((await first).statusCode).toBe(200);
    });

    it('answers 502 when the run fails or ends with an error', async () => {
        const failing = createPromptApiServer(() => Promise.reject(new Error('claude -p printed no result: not logged in')));
        const failed = await failing.inject({
            method: 'POST',
            url: '/run',
            payload: { prompt: 'x' },
        });

        expect(failed.statusCode).toBe(502);
        const body = failed.json();

        expect(body).toEqual({
            status: 'error',
            message: 'claude -p printed no result: not logged in',
        });

        const erroring = createPromptApiServer(() => Promise.resolve({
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
