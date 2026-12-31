import {
    describe, expect, it, vi,
} from 'vitest';

import type { PromptApi } from '../jobSearchRound/promptApi';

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

function createProvider(promptApi: PromptApi) {
    return createPromptApiLlmProvider({
        name: 'codex',
        promptApi,
        model: 'gpt-6-luna',
        reasoningEffort: 'low',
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

    it('stops the run after the timeout of the request', async () => {
        const timeoutSignal = new AbortController().signal;
        const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeoutSignal);
        const promptApi = vi.fn<PromptApi>(() => Promise.resolve({
            ok: true,
            result: '{}',
        }));

        await createProvider(promptApi).requestJson(REQUEST);

        expect(timeout).toHaveBeenCalledExactlyOnceWith(1000);
        const anyRequest = expect.anything();

        expect(promptApi).toHaveBeenCalledWith(anyRequest, timeoutSignal);
        timeout.mockRestore();
    });

    it('runs with the tools when the request enables them, and stops when its signal aborts', async () => {
        const controller = new AbortController();
        let runSignal: AbortSignal | undefined;
        const promptApi = vi.fn<PromptApi>((_request, signal) => {
            runSignal = signal;

            return Promise.resolve({
                ok: true,
                result: '{}',
            });
        });

        await createProvider(promptApi).requestJson({
            ...REQUEST,
            toolsEnabled: true,
            signal: controller.signal,
        });

        const withTools = expect.objectContaining({ toolsEnabled: true });

        expect(promptApi).toHaveBeenCalledWith(withTools, runSignal);
        expect(runSignal?.aborted).toBe(false);
        controller.abort();
        expect(runSignal?.aborted).toBe(true);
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
