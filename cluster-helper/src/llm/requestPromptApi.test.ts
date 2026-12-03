import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import {
    afterEach, describe, expect, it, vi,
} from 'vitest';

import type { LlmJsonRequest } from './requestChatCompletion';
import {
    buildPromptApiPrompt, extractJsonText, type PromptApiProvider, requestPromptApi,
} from './requestPromptApi';

const NO_REASONING_EFFORT = undefined;

const REQUEST: LlmJsonRequest = {
    messages: [
        {
            role: 'system',
            content: 'Extract the shopping items.',
        },
        {
            role: 'user',
            content: 'купи хлеб',
        },
    ],
    jsonSchema: {
        name: 'add-shopping-items',
        schema: {
            type: 'object',
            properties: { items: { type: 'array' } },
        },
    },
};

function parseBody(init: RequestInit | undefined): unknown {
    const text = String(init?.body);

    return JSON.parse(text);
}

function createProvider(fetch: MtlsClient['fetch'], reasoningEffort: string | undefined): PromptApiProvider {
    return {
        name: 'codex',
        client: {
            fetch,
            close: () => Promise.resolve(),
        },
        model: 'gpt-6-luna',
        reasoningEffort,
        timeoutMs: 1000,
    };
}

function respond(status: number, body: unknown) {
    return vi.fn<MtlsClient['fetch']>(() => {
        const response = Response.json(body, { status });

        return Promise.resolve(response);
    });
}

afterEach(() => {
    vi.useRealTimers();
});

describe('buildPromptApiPrompt', () => {
    it('puts the instructions, the schema and then the message into one prompt', () => {
        const prompt = buildPromptApiPrompt(REQUEST);

        const startsWithInstructions = prompt.startsWith('Extract the shopping items.');
        const endsWithMessage = prompt.endsWith('The message:\n\nкупи хлеб');

        expect(startsWithInstructions).toBe(true);
        expect(prompt).toContain('{"type":"object","properties":{"items":{"type":"array"}}}');
        expect(endsWithMessage).toBe(true);
    });
});

describe('extractJsonText', () => {
    it.each([
        [
            '{"items":["Хлеб"]}',
            '{"items":["Хлеб"]}',
        ],
        [
            '\n```json\n{"items":["Хлеб"]}\n```\n',
            '{"items":["Хлеб"]}',
        ],
        [
            '```\n{"items":[]}\n```',
            '{"items":[]}',
        ],
        [
            '```',
            '```',
        ],
    ])('reads %j as %j', (answer, json) => {
        const extracted = extractJsonText(answer);

        expect(extracted).toBe(json);
    });
});

describe('requestPromptApi', () => {
    it('sends the prompt with the model, the reasoning effort and the time limit', async () => {
        const fetch = respond(200, {
            status: 'ok',
            result: '```json\n{"items":["Хлеб"]}\n```',
        });

        const json = await requestPromptApi({
            provider: createProvider(fetch, 'low'),
            request: REQUEST,
        });

        expect(json).toBe('{"items":["Хлеб"]}');
        const [
            path,
            init,
        ] = fetch.mock.calls[0] ?? [];

        expect(path).toBe('/run');
        expect(init?.method).toBe('POST');
        const body: unknown = parseBody(init);

        expect(body).toEqual({
            prompt: buildPromptApiPrompt(REQUEST),
            model: 'gpt-6-luna',
            reasoningEffort: 'low',
            timeoutMs: 1000,
            withoutTools: true,
        });
    });

    it('sends no reasoning effort when the provider has none', async () => {
        const fetch = respond(200, {
            status: 'ok',
            result: '{}',
        });

        await requestPromptApi({
            provider: createProvider(fetch, NO_REASONING_EFFORT),
            request: REQUEST,
        });

        const body: unknown = parseBody(fetch.mock.calls[0]?.[1]);

        expect(body).not.toHaveProperty('reasoningEffort');
    });

    it('fails with the message of a busy or failed prompt API', async () => {
        const busyFetch = respond(409, {
            status: 'error',
            message: 'Another prompt is running',
        });
        const busy = requestPromptApi({
            provider: createProvider(busyFetch, 'low'),
            request: REQUEST,
        });

        await expect(busy).rejects.toThrow('codex request failed: 409 Another prompt is running');

        const failedFetch = respond(502, {
            status: 'error',
            result: '401 Unauthorized',
            isError: true,
        });
        const failed = requestPromptApi({
            provider: createProvider(failedFetch, 'low'),
            request: REQUEST,
        });

        await expect(failed).rejects.toThrow('codex request failed: 502 401 Unauthorized');
    });

    it('fails when the answer has no result', async () => {
        const fetch = respond(200, { status: 'ok' });
        const request = requestPromptApi({
            provider: createProvider(fetch, 'low'),
            request: REQUEST,
        });

        await expect(request).rejects.toThrow('codex response did not contain a result');
    });

    it('stops waiting after the run limit and the grace time', async () => {
        vi.useFakeTimers();

        const fetch = vi.fn<MtlsClient['fetch']>((_path, init) => new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }));
        const request = requestPromptApi({
            provider: createProvider(fetch, 'low'),
            request: REQUEST,
        });
        const assertion = expect(request).rejects.toThrow('codex request timed out after 16000ms');

        await vi.advanceTimersByTimeAsync(16_000);

        await assertion;
    });
});
