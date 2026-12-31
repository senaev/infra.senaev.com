import {
    describe, expect, it, vi,
} from 'vitest';

import { OPENROUTER_PROVIDER } from './llmProviders';

vi.mock('../env', () => {
    return {
        OPENROUTER_API_KEY: 'key',
        API_DOMAIN: 'example.com',
    };
});

describe('OPENROUTER_PROVIDER', () => {
    it('refuses a request with tools without calling OpenRouter, so the next provider gets it', async () => {
        const fetchMock = vi.fn();

        vi.stubGlobal('fetch', fetchMock);

        const answer = OPENROUTER_PROVIDER.requestJson({
            messages: [
                {
                    role: 'user',
                    content: 'hi',
                },
            ],
            jsonSchema: {
                name: 'answer',
                schema: {},
            },
            timeoutMs: 1000,
            toolsEnabled: true,
            signal: undefined,
        });

        await expect(answer).rejects.toThrow('openrouter has no tools');
        expect(fetchMock).not.toHaveBeenCalled();
        vi.unstubAllGlobals();
    });
});
