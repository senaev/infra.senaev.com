import {
    afterEach, describe, expect, it, vi,
} from 'vitest';

import { type LlmRequest, OPENROUTER_PROVIDER } from './llmProviders';

vi.mock('../env', () => {
    return {
        OPENROUTER_API_KEY: 'key',
        API_DOMAIN: 'example.com',
    };
});

const REQUEST: LlmRequest = {
    messages: [
        {
            role: 'user',
            content: 'hi',
        },
    ],
    jsonSchema: {
        name: 'answer',
        schema: { type: 'object' },
    },
    timeoutMs: 1000,
    toolsEnabled: false,
    signal: undefined,
};

/** Stubs `fetch` with one that answers with `response`. */
function stubFetch(response: Response) {
    const fetchMock = vi.fn((_url: string, _init: RequestInit) => Promise.resolve(response));

    vi.stubGlobal('fetch', fetchMock);

    return fetchMock;
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('OPENROUTER_PROVIDER', () => {
    it('sends a strict JSON schema request and returns the message content', async () => {
        const body = JSON.stringify({ choices: [{ message: { content: '{"a":1}' } }] });
        const fetchMock = stubFetch(new Response(body));

        const answer = await OPENROUTER_PROVIDER.requestJson(REQUEST);

        const [
            url,
            init,
        ] = fetchMock.mock.calls[0] ?? [];
        const sent = String(init?.body);
        const sentJson: unknown = JSON.parse(sent);

        expect(answer).toBe('{"a":1}');
        expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
        expect(init?.headers).toEqual({
            'Content-Type': 'application/json',
            Authorization: 'Bearer key',
            'HTTP-Referer': 'https://example.com',
            'X-Title': 'senaev.com cluster-helper',
        });
        expect(sentJson).toEqual({
            model: 'google/gemini-3-flash-preview',
            temperature: 0,
            messages: REQUEST.messages,
            response_format: {
                type: 'json_schema',
                json_schema: {
                    strict: true,
                    name: 'answer',
                    schema: { type: 'object' },
                },
            },
        });
    });

    it('throws on an HTTP error, with its status and body', async () => {
        stubFetch(new Response('loading model', { status: 503 }));

        const answer = OPENROUTER_PROVIDER.requestJson(REQUEST);

        await expect(answer).rejects.toThrow('OpenRouter request failed: 503 loading model');
    });

    it('throws when the response has no message content', async () => {
        const body = JSON.stringify({ choices: [] });

        stubFetch(new Response(body));

        const answer = OPENROUTER_PROVIDER.requestJson(REQUEST);

        await expect(answer).rejects.toThrow('OpenRouter response did not contain message content');
    });

    it('stops the request after the timeout, or earlier when the signal of the caller aborts', async () => {
        const timeoutController = new AbortController();
        const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeoutController.signal);
        const caller = new AbortController();
        const body = JSON.stringify({ choices: [{ message: { content: '{}' } }] });
        const fetchMock = stubFetch(new Response(body));

        await OPENROUTER_PROVIDER.requestJson({
            ...REQUEST,
            signal: caller.signal,
        });

        const signal = fetchMock.mock.calls[0]?.[1].signal;

        expect(timeout).toHaveBeenCalledExactlyOnceWith(1000);
        expect(signal?.aborted).toBe(false);
        caller.abort();
        expect(signal?.aborted).toBe(true);
    });

    it('refuses a request with tools without calling OpenRouter, so the next provider gets it', async () => {
        const fetchMock = stubFetch(new Response('{}'));

        const answer = OPENROUTER_PROVIDER.requestJson({
            ...REQUEST,
            toolsEnabled: true,
        });

        await expect(answer).rejects.toThrow('OpenRouter has no tools');
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
