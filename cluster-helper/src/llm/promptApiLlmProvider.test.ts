import { isString } from 'senaev-utils/src/utils/String/isString';
import {
    describe, expect, it, vi,
} from 'vitest';

import type { LlmRequest } from './llmProviders';
import { createPromptApiLlmProvider } from './promptApiLlmProvider';

const REQUEST: LlmRequest = {
    messages: [
        {
            role: 'system',
            content: 'Extract the items.',
        },
        {
            role: 'user',
            content: 'купи хлеб',
        },
    ],
    jsonSchema: {
        name: 'items',
        schema: { type: 'object' },
    },
    timeoutMs: 1000,
    toolsEnabled: false,
    signal: undefined,
};

/** A provider whose `/run` answers with `status` and `body`, as JSON unless it is a string. */
function createProvider(status: number, body: unknown) {
    const text = isString(body) ? body : JSON.stringify(body);
    const fetch = vi.fn((_path: string, _init: RequestInit | undefined) => Promise.resolve(new Response(text, { status })));
    const provider = createPromptApiLlmProvider({
        name: 'codex',
        client: { fetch },
        model: 'gpt-6-luna',
        reasoningEffort: 'low',
    });

    return {
        fetch,
        provider,
    };
}

/** The signal that the provider passed to `fetch`. */
function fetchSignal(fetch: ReturnType<typeof createProvider>['fetch']): AbortSignal | null | undefined {
    return fetch.mock.calls[0]?.[1]?.signal;
}

describe('createPromptApiLlmProvider', () => {
    it('posts the messages without tools, with the schema, model and effort, to /run and returns the result', async () => {
        const { fetch, provider } = createProvider(200, {
            status: 'ok',
            result: '{"items":["Хлеб"]}',
        });

        const answer = await provider.requestJson(REQUEST);

        const anySignal = expect.any(AbortSignal);

        expect(answer).toBe('{"items":["Хлеб"]}');
        expect(fetch).toHaveBeenCalledExactlyOnceWith('/run', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: '{"prompt":"system:\\nExtract the items.\\n\\nuser:\\nкупи хлеб","jsonSchema":{"type":"object"},"model":"gpt-6-luna","reasoningEffort":"low","toolsEnabled":false}',
            signal: anySignal,
        });
    });

    it('stops the run after the timeout of the request', async () => {
        const timeoutSignal = new AbortController().signal;
        const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeoutSignal);
        const { fetch, provider } = createProvider(200, { result: '{}' });

        await provider.requestJson(REQUEST);

        expect(timeout).toHaveBeenCalledExactlyOnceWith(1000);
        const runSignal = fetchSignal(fetch);

        expect(runSignal).toBe(timeoutSignal);
        timeout.mockRestore();
    });

    it('runs with the tools when the request enables them, and stops when its signal aborts', async () => {
        const controller = new AbortController();
        const { fetch, provider } = createProvider(200, { result: '{}' });

        await provider.requestJson({
            ...REQUEST,
            toolsEnabled: true,
            signal: controller.signal,
        });

        const body = fetch.mock.calls[0]?.[1]?.body;
        const runSignal = fetchSignal(fetch);

        expect(body).toContain('"toolsEnabled":true');
        expect(runSignal?.aborted).toBe(false);
        controller.abort();
        expect(runSignal?.aborted).toBe(true);
    });

    it('throws the message of a failed run, so the next provider is asked', async () => {
        const { provider } = createProvider(502, {
            status: 'error',
            message: 'claude -p printed no result: not logged in',
        });

        const answer = provider.requestJson(REQUEST);

        await expect(answer).rejects.toThrow('claude -p printed no result: not logged in');
    });

    it('throws the whole result of a failed run when it has no message', async () => {
        const result = `You've hit your weekly limit · resets Dec 4. ${'x'.repeat(600)}`;
        const { provider } = createProvider(502, {
            status: 'error',
            result,
        });

        const answer = provider.requestJson(REQUEST);

        await expect(answer).rejects.toThrow(result);
    });

    it('throws the status with a body that is not JSON, e.g. of a busy agent', async () => {
        const { provider } = createProvider(409, 'busy');

        const answer = provider.requestJson(REQUEST);

        await expect(answer).rejects.toThrow('HTTP 409: busy');
    });

    it('throws when a successful answer has no result', async () => {
        const { provider } = createProvider(200, { status: 'ok' });

        const answer = provider.requestJson(REQUEST);

        await expect(answer).rejects.toThrow('HTTP 200: {"status":"ok"}');
    });
});
