import type { PromptReasoningEffort } from 'senaev-utils/src/promptApi/promptApiContract';
import { createAbortSignalWithTimeout } from 'senaev-utils/src/utils/Abort/createAbortSignalWithTimeout/createAbortSignalWithTimeout';

import type { PromptApi } from '../jobSearchRound/promptApi';

import type { LlmProvider } from './llmProviders';

/** As long as OpenRouter gets: a short answer, which the next provider gives when this one hangs. */
const PROMPT_API_LLM_TIMEOUT_MS = 60_000;

/**
 * Claude Code or Codex through its prompt API, with no tools: the messages come from outside, so
 * the run can only answer. A busy agent answers 409 at once, and the next provider gets the request.
 */
export function createPromptApiLlmProvider({
    name,
    promptApi,
    model,
    reasoningEffort,
}: {
    name: string;
    promptApi: PromptApi;
    model: string;
    reasoningEffort: PromptReasoningEffort | undefined;
}): LlmProvider {
    return {
        name,
        requestJson: async ({ messages, jsonSchema }) => {
            const prompt = messages.map(({ role, content }) => `${role}:\n${content}`).join('\n\n');
            const signal = createAbortSignalWithTimeout(PROMPT_API_LLM_TIMEOUT_MS);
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
