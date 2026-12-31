import type { PromptReasoningEffort } from 'senaev-utils/src/promptApi/promptApiContract';
import { createAbortSignalWithTimeout } from 'senaev-utils/src/utils/Abort/createAbortSignalWithTimeout/createAbortSignalWithTimeout';

import type { PromptApi } from '../jobSearchRound/promptApi';

import type { LlmProvider } from './llmProviders';

/**
 * Claude Code or Codex through its prompt API, with no tools: the messages come from outside, so
 * the run can only answer. A busy agent answers 409 at once, and a run longer than `timeoutMs` is
 * stopped: the next provider gets the request.
 */
export function createPromptApiLlmProvider({
    name,
    promptApi,
    model,
    reasoningEffort,
    timeoutMs,
}: {
    name: string;
    promptApi: PromptApi;
    model: string;
    reasoningEffort: PromptReasoningEffort | undefined;
    timeoutMs: number;
}): LlmProvider {
    return {
        name,
        requestJson: async ({ messages, jsonSchema }) => {
            const prompt = messages.map(({ role, content }) => `${role}:\n${content}`).join('\n\n');
            const signal = createAbortSignalWithTimeout(timeoutMs);
            const answer = await promptApi({
                prompt,
                jsonSchema: jsonSchema.schema,
                sessionId: undefined,
                model,
                reasoningEffort,
                toolsEnabled: false,
            }, signal);

            if (!answer.ok) {
                throw new Error(`${name} failed: ${answer.message}`);
            }

            return answer.result;
        },
    };
}
