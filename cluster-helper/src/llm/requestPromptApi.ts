import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import { isString } from 'senaev-utils/src/utils/String/isString';

import type { LlmJsonRequest } from './requestChatCompletion';

/**
 * The prompt API of a code agent of the LLM workspace (`claude-code/prompt-api/`,
 * `codex/prompt-api/`): `POST /run` on its mTLS port runs one prompt with the CLI of the agent.
 */
export type PromptApiProvider = {
    name: string;
    client: MtlsClient;
    model: string;
    /** Only Codex takes it; undefined for Claude Code. */
    reasoningEffort: string | undefined;
    /** The prompt API stops the run after this time. */
    timeoutMs: number;
};

// The time the answer of a stopped run may take on top of the run limit: the prompt API answers
// only once the CLI has closed, up to 10 s after SIGTERM.
const RESPONSE_GRACE_MS = 15_000;
const CODE_FENCE = '```';

type PromptApiResponse = {
    status?: unknown;
    result?: unknown;
    message?: unknown;
};

/**
 * A CLI agent has no JSON schema response format, so the schema goes into the prompt, and the
 * `parse` of `callLlmJson` checks the answer.
 */
export function buildPromptApiPrompt({ messages, jsonSchema }: LlmJsonRequest): string {
    const instructions = messages.filter(({ role }) => role === 'system').map(({ content }) => content);
    const inputs = messages.filter(({ role }) => role !== 'system').map(({ content }) => content);

    return [
        ...instructions,
        'Do not run commands, read files or use tools: answer from this prompt alone.',
        'Answer with one JSON object that matches this JSON schema, and nothing else: no Markdown, no code fence, no explanation.',
        JSON.stringify(jsonSchema.schema),
        'The message:',
        ...inputs,
    ].join('\n\n');
}

/** The JSON of the answer: the model may still wrap it in a Markdown code fence. */
export function extractJsonText(answer: string): string {
    const trimmed = answer.trim();

    if (!trimmed.startsWith(CODE_FENCE) || !trimmed.endsWith(CODE_FENCE) || trimmed.length < CODE_FENCE.length * 2) {
        return trimmed;
    }

    const firstLineEnd = trimmed.indexOf('\n');

    if (firstLineEnd === -1) {
        return trimmed;
    }

    return trimmed.slice(firstLineEnd + 1, -CODE_FENCE.length).trim();
}

/** Runs the request on the prompt API of a code agent and returns the JSON text of its answer. */
export async function requestPromptApi({
    provider,
    request,
}: {
    provider: PromptApiProvider;
    request: LlmJsonRequest;
}): Promise<string> {
    const controller = new AbortController();
    const responseTimeoutMs = provider.timeoutMs + RESPONSE_GRACE_MS;
    const timeoutId = setTimeout(() => {
        controller.abort(new Error(`${provider.name} request timed out after ${responseTimeoutMs}ms`));
    }, responseTimeoutMs);

    try {
        const response = await provider.client.fetch('/run', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                prompt: buildPromptApiPrompt(request),
                model: provider.model,
                ...provider.reasoningEffort !== undefined && { reasoningEffort: provider.reasoningEffort },
                timeoutMs: provider.timeoutMs,
                // The message comes from outside: the CLI gets no tools, so a message that asks
                // for a command cannot run one. The prompt line above is only guidance.
                withoutTools: true,
            }),
            signal: controller.signal,
        });
        const body = (await response.json()) as PromptApiResponse;

        if (!response.ok) {
            // 409: another run is going on; 502: the run failed. The message says why; it holds
            // no prompt text.
            const reason = isString(body.message) ? body.message : body.result;

            throw new Error(`${provider.name} request failed: ${response.status} ${String(reason)}`);
        }

        if (!isString(body.result)) {
            throw new Error(`${provider.name} response did not contain a result`);
        }

        return extractJsonText(body.result);
    } catch (error) {
        if (controller.signal.aborted) {
            throw controller.signal.reason;
        }

        throw error;
    } finally {
        clearTimeout(timeoutId);
    }
}
