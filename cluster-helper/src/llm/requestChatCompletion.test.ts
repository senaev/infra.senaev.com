import {
    afterEach, describe, expect, it, vi,
} from 'vitest';

import { type ChatCompletionEndpoint, requestChatCompletion } from './requestChatCompletion';

const PROVIDER: ChatCompletionEndpoint = {
    name: 'test-provider',
    url: 'http://test-provider/v1/chat/completions',
    model: 'default',
    headers: { 'X-Test': 'yes' },
    maxTokens: 256,
};

function requestWithSignal(endpoint: ChatCompletionEndpoint, signal: AbortSignal | undefined) {
    return requestChatCompletion({
        endpoint,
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
        signal,
    });
}

function request(endpoint: ChatCompletionEndpoint = PROVIDER) {
    return requestWithSignal(endpoint, undefined);
}

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('requestChatCompletion', () => {
    it('sends a JSON schema request and returns the message content', async () => {
        const fetchMock = vi.fn((_url: string, _init: RequestInit) => Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: '{"a":1}' } }] }))));

        vi.stubGlobal('fetch', fetchMock);

        const requestResult = request();

        await expect(requestResult).resolves.toBe('{"a":1}');

        const [
            url,
            init,
        ] = fetchMock.mock.calls[0] ?? [];

        expect(url).toBe(PROVIDER.url);
        expect(init?.headers).toEqual({
            'Content-Type': 'application/json',
            'X-Test': 'yes',
        });
        const StringResult = String(init?.body);
        const parsed = JSON.parse(StringResult);

        expect(parsed).toEqual({
            model: 'default',
            temperature: 0,
            max_tokens: 256,
            messages: [
                {
                    role: 'user',
                    content: 'hi',
                },
            ],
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

    it('omits max_tokens when the provider has no limit', async () => {
        const fetchMock = vi.fn((_url: string, _init: RequestInit) => Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: '{}' } }] }))));

        vi.stubGlobal('fetch', fetchMock);

        await request({
            ...PROVIDER,
            maxTokens: null,
        });

        const StringResult = String(fetchMock.mock.calls[0]?.[1].body);
        const parsed = JSON.parse(StringResult);

        expect(parsed).not.toHaveProperty('max_tokens');
    });

    it('throws on an HTTP error', async () => {
        const mock = vi.fn(() => Promise.resolve(new Response('loading model', { status: 503 })));

        vi.stubGlobal('fetch', mock);

        const requestResult = request();

        await expect(requestResult).rejects.toThrow('test-provider request failed: 503 loading model');
    });

    it('throws when the response has no message content', async () => {
        const mock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ choices: [] }))));

        vi.stubGlobal('fetch', mock);

        const requestResult = request();

        await expect(requestResult).rejects.toThrow('test-provider response did not contain message content');
    });

    it.each([
        {
            label: 'JSON body',
            method: 'json',
            status: 200,
        },
        {
            label: 'error body',
            method: 'text',
            status: 503,
        },
    ])('keeps the timeout active while reading the $label', async ({ method, status }) => {
        vi.useFakeTimers();
        let signal: AbortSignal | undefined;

        const mock = vi.fn((_url: string, init: RequestInit) => {
            signal = init.signal as AbortSignal;
            const readBody = () => new Promise<never>((_resolve, reject) => {
                signal?.addEventListener('abort', () => reject(signal?.reason), { once: true });
            });

            return Promise.resolve({
                ok: status === 200,
                status,
                json: method === 'json' ? readBody : vi.fn(),
                text: method === 'text' ? readBody : vi.fn(),
            } as unknown as Response);
        });

        vi.stubGlobal('fetch', mock);

        const requestResult = request();
        const assertion = expect(requestResult).rejects.toThrow('test-provider request timed out after 1000ms');

        await vi.advanceTimersByTimeAsync(1000);
        await assertion;
        expect(signal?.aborted).toBe(true);
        const timerCount = vi.getTimerCount();

        expect(timerCount).toBe(0);
    });

    it('aborts the request after the timeout', async () => {
        vi.useFakeTimers();
        const mock = vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }));

        vi.stubGlobal('fetch', mock);

        const result = request();
        const assertion = expect(result).rejects.toThrow('test-provider request timed out after 1000ms');

        await vi.advanceTimersByTimeAsync(1000);
        await assertion;
    });

    it('aborts the request when the signal of the caller aborts', async () => {
        const mock = vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }));

        vi.stubGlobal('fetch', mock);

        const controller = new AbortController();
        const stopReason = new Error('stopped');
        const result = requestWithSignal(PROVIDER, controller.signal);

        controller.abort(stopReason);
        await expect(result).rejects.toBe(stopReason);
    });

    it('sends nothing when the signal of the caller has already aborted', async () => {
        const mock = vi.fn();

        vi.stubGlobal('fetch', mock);

        const stopReason = new Error('stopped');
        const abortedSignal = AbortSignal.abort(stopReason);
        const result = requestWithSignal(PROVIDER, abortedSignal);

        await expect(result).rejects.toBe(stopReason);
        expect(mock).not.toHaveBeenCalled();
    });
});
