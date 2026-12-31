import {
    describe, expect, it, vi,
} from 'vitest';

import type { PromptApi } from '../jobSearchRound/promptApi';

import { createPromptApiLlmProvider } from './promptApiLlmProvider';

const REQUEST = {
    messages: [
        {
            role: 'system' as const,
            content: 'Extract the items.',
        },
        {
            role: 'user' as const,
            content: 'купи хлеб',
        },
    ],
    jsonSchema: {
        name: 'items',
        schema: { type: 'object' },
    },
};

function createProvider(promptApi: PromptApi) {
    return createPromptApiLlmProvider({
        name: 'codex',
        promptApi,
        model: 'gpt-6-luna',
        reasoningEffort: 'low',
        timeoutMs: 60_000,
    });
}

describe('createPromptApiLlmProvider', () => {
    it('runs the messages without tools, with the schema, model and effort, and returns the answer', async () => {
        const promptApi = vi.fn<PromptApi>(() => Promise.resolve({
            ok: true,
            result: '{"items":["Хлеб"]}',
        }));

        const answer = await createProvider(promptApi).requestJson(REQUEST);

        const anySignal = expect.any(AbortSignal);

        expect(answer).toBe('{"items":["Хлеб"]}');
        expect(promptApi).toHaveBeenCalledExactlyOnceWith({
            prompt: 'system:\nExtract the items.\n\nuser:\nкупи хлеб',
            jsonSchema: { type: 'object' },
            sessionId: undefined,
            model: 'gpt-6-luna',
            reasoningEffort: 'low',
            toolsEnabled: false,
        }, anySignal);
    });

    it('throws when the run fails, so the next provider is asked', async () => {
        const provider = createProvider(() => Promise.resolve({
            ok: false,
            message: 'Another prompt is running',
            limitReached: false,
        }));

        const answer = provider.requestJson(REQUEST);

        await expect(answer).rejects.toThrow('codex failed: Another prompt is running');
    });
});
