import type { PromptApiRequest } from 'senaev-utils/src/promptApi/promptApiContract';
import { isString } from 'senaev-utils/src/utils/String/isString';
import {
    describe, expect, it, vi,
} from 'vitest';

import { createPromptApi } from './promptApi';

const X_REQUEST: PromptApiRequest = {
    prompt: 'x',
    jsonSchema: undefined,
    sessionId: undefined,
    model: undefined,
    reasoningEffort: undefined,
    toolsEnabled: true,
};

/** A client whose `/run` answers with `status` and `body`, as JSON unless it is a string. */
function createClient(status: number, body: unknown) {
    const text = isString(body) ? body : JSON.stringify(body);
    const fetch = vi.fn((_path: string, _init: RequestInit | undefined) => Promise.resolve(new Response(text, { status })));

    return {
        fetch,
        run: createPromptApi({ fetch }),
    };
}

const { signal } = new AbortController();

describe('createPromptApi', () => {
    it('posts the prompt and the JSON Schema to /run and returns the result', async () => {
        const { fetch, run } = createClient(200, {
            status: 'ok',
            result: '{"apply":{}}',
        });

        const result = await run({
            prompt: 'Do a round',
            jsonSchema: { type: 'object' },
            sessionId: '98c99010-0d60-436d-b52a-4b126a0b7fd3',
            model: 'gpt-6-luna',
            reasoningEffort: 'low',
            toolsEnabled: false,
        }, signal);

        expect(result).toEqual({
            ok: true,
            result: '{"apply":{}}',
        });
        expect(fetch).toHaveBeenCalledExactlyOnceWith('/run', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: '{"prompt":"Do a round","jsonSchema":{"type":"object"},"sessionId":"98c99010-0d60-436d-b52a-4b126a0b7fd3","model":"gpt-6-luna","reasoningEffort":"low","toolsEnabled":false}',
            signal,
        });
    });

    it('reports a used-up subscription limit', async () => {
        const { run } = createClient(502, {
            status: 'error',
            result: 'You\'ve hit your weekly limit · resets Dec 4',
            isError: true,
        });

        const result = await run(X_REQUEST, signal);

        expect(result).toEqual({
            ok: false,
            message: 'You\'ve hit your weekly limit · resets Dec 4',
            limitReached: true,
        });
    });

    it('reports another failure with its message', async () => {
        const { run } = createClient(502, {
            status: 'error',
            message: 'claude -p printed no result: not logged in',
        });

        const result = await run(X_REQUEST, signal);

        expect(result).toEqual({
            ok: false,
            message: 'claude -p printed no result: not logged in',
            limitReached: false,
        });
    });

    it('reports a body that is not JSON with the status', async () => {
        const { run } = createClient(409, 'busy');

        const result = await run(X_REQUEST, signal);

        expect(result).toEqual({
            ok: false,
            message: 'HTTP 409: busy',
            limitReached: false,
        });
    });
});
