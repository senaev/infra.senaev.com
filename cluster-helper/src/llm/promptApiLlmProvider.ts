import { PROMPT_API_RUN_PATH, type PromptReasoningEffort } from 'senaev-utils/src/promptApi/promptApiContract';
import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';
import { parseJsonObject } from 'senaev-utils/src/utils/Object/parseJsonObject/parseJsonObject';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { createAbortSignalWithTimeout } from 'senaev-utils/src/utils/Abort/createAbortSignalWithTimeout/createAbortSignalWithTimeout';

import type { LlmProvider } from './llmProviders';

/**
 * How long to wait for the answer of a prompt API: its own run limit (60 minutes, in
 * `claude-code/prompt-api/main.ts` and `codex/prompt-api/main.ts`) and a minute for the answer.
 */
export const PROMPT_API_RESPONSE_TIMEOUT_MS = 61 * 60 * 1000;

/** Why the run failed: the message of the prompt API, or the status and body of its answer. */
function describeFailure({
    status, text, fields,
}: {
    status: number;
    text: string;
    fields: JsonObject;
}): string {
    const reason = isString(fields.message) ? fields.message : fields.result;

    if (isString(reason) && reason.trim() !== '') {
        return reason;
    }

    return `HTTP ${status}: ${text}`;
}

/**
 * Claude Code or Codex through `POST /run` of its prompt API. It answers when the run ends: 200
 * with `{ result }`, or 502 with `{ result }` or `{ message }` when the run failed, 409 at once
 * while another run is going on. Any failure is thrown, so the next provider gets the request;
 * so is a run longer than `timeoutMs`, which is stopped. Turn the tools on only for a trusted
 * prompt: with them, the run can read and change files and call MCP servers.
 */
export function createPromptApiLlmProvider({
    name,
    client,
    model,
    reasoningEffort,
}: {
    name: string;
    client: Pick<MtlsClient, 'fetch'>;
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
            const response = await client.fetch(PROMPT_API_RUN_PATH, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    prompt,
                    jsonSchema: jsonSchema.schema,
                    sessionId: undefined,
                    model,
                    reasoningEffort,
                    toolsEnabled,
                }),
                signal: createAbortSignalWithTimeout(timeoutMs, signal),
            });
            const text = await response.text();
            // A body that is not a JSON object has no fields: the failure then quotes it with the status.
            const fields = parseJsonObject(text) ?? {};

            if (response.ok && isString(fields.result)) {
                return fields.result;
            }

            // `callLlmJson` logs the whole error with the provider.
            const failure = describeFailure({
                status: response.status,
                text,
                fields,
            });

            throw new Error(failure);
        },
    };
}
