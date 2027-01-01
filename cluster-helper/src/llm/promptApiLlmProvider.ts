import type { PromptReasoningEffort } from 'senaev-utils/src/promptApi/promptApiContract';
import { createAbortSignalWithTimeout } from 'senaev-utils/src/utils/Abort/createAbortSignalWithTimeout/createAbortSignalWithTimeout';

import type { PromptApi } from '../jobSearchRound/promptApi';

import type { LlmProvider } from './llmProviders';

/**
 * Claude Code or Codex through its prompt API. Turn the tools on only for a trusted prompt: with
 * them, the run can read and change files and call MCP servers. A busy agent answers 409 at once,
 * and a run longer than `timeoutMs` is stopped: the next provider gets the request.
 */
export function createPromptApiLlmProvider({
    name,
    promptApi,
    model,
    reasoningEffort,
}: {
    name: string;
    promptApi: PromptApi;
    /** Undefined runs the default model of the agent. */
    model: string | undefined;
    reasoningEffort: PromptReasoningEffort | undefined;
}): LlmProvider {
    return {
        name,
        requestJson: async ({
            messages, jsonSchema, timeoutMs, toolsEnabled, signal,
        }) => {
            const prompt = messages.map(({ role, content }) => `${role}:\n${content}`).join('\n\n');
            const runSignal = createAbortSignalWithTimeout(timeoutMs, signal);
            const answer = await promptApi({
                prompt,
                jsonSchema: jsonSchema.schema,
                sessionId: undefined,
                model,
                reasoningEffort,
                toolsEnabled,
            }, runSignal);

            if (!answer.ok) {
                // `callLlmJson` records the provider with the error.
                throw new Error(answer.message);
            }

            return answer.result;
        },
    };
}
