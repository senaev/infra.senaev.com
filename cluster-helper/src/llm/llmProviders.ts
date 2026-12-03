import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';

import {
    LLM_SERVER_URL, OPENROUTER_API_KEY, API_DOMAIN,
} from '../env';

import { type LlmJsonRequest, requestChatCompletion } from './requestChatCompletion';
import { requestPromptApi } from './requestPromptApi';

/** One LLM that `callLlmJson` can ask. */
export type LlmProvider = {
    name: string;
    /** Returns the JSON text of the answer. Throws when there is no answer. */
    requestJson: (request: LlmJsonRequest) => Promise<string>;
};

/** An OpenAI-compatible `/chat/completions` endpoint. */
export type ChatCompletionProvider = {
    name: string;
    enabled: boolean;
    url: string;
    model: string;
    headers: Record<string, string>;
    timeoutMs: number;
    maxTokens: number | null;
};

// Qwen3-4B on the iGPU of senaev-media: ~17 tokens/s for the prompt, ~4 tokens/s for the
// answer. A prompt that is not in the cache yet can take ~40 s.
const LLM_SERVER_TIMEOUT_MS = 90_000;
const LLM_SERVER_MAX_TOKENS = 1024;

const OPENROUTER_TIMEOUT_MS = 60_000;

// A CLI run starts the agent first, so it is slower than an API call. Tricky Dad answers the
// user before it asks the LLM, so a slow run only delays the report.
const CODE_AGENT_TIMEOUT_MS = 60_000;

export const LLM_SERVER_PROVIDER: ChatCompletionProvider = {
    name: 'llm-server',
    // Disabled on 2026-11-13: Tricky Dad does not use it. The server itself still runs.
    enabled: false,
    url: `${LLM_SERVER_URL}/v1/chat/completions`,
    // llama-server serves one model and ignores this field.
    model: 'default',
    headers: {},
    timeoutMs: LLM_SERVER_TIMEOUT_MS,
    maxTokens: LLM_SERVER_MAX_TOKENS,
};

export const OPENROUTER_PROVIDER: ChatCompletionProvider = {
    name: 'openrouter',
    enabled: true,
    url: 'https://openrouter.ai/api/v1/chat/completions',
    model: 'google/gemini-3-flash-preview',
    headers: {
        Authorization: `Bearer ${OPENROUTER_API_KEY}`,
        'HTTP-Referer': `https://${API_DOMAIN}`,
        'X-Title': 'senaev.com cluster-helper',
    },
    timeoutMs: OPENROUTER_TIMEOUT_MS,
    maxTokens: null,
};

function fromChatCompletionProvider(provider: ChatCompletionProvider): LlmProvider {
    return {
        name: provider.name,
        requestJson: ({ messages, jsonSchema }) => requestChatCompletion({
            provider,
            messages,
            jsonSchema,
        }),
    };
}

/**
 * LLM provider fallback: first the code agents of the LLM workspace, which run on the
 * subscriptions, with their fast and cheap models: Codex, then Claude Code. A code agent that is
 * busy with another prompt answers 409 at once, and the request goes to the next provider. Then
 * the home llm-server (if enabled), then OpenRouter, which is paid per request.
 */
export function createLlmProviderFallbackOrder({
    codexClient,
    claudeCodeClient,
}: {
    codexClient: MtlsClient;
    claudeCodeClient: MtlsClient;
}): LlmProvider[] {
    const codex = {
        name: 'codex',
        client: codexClient,
        // "Fast and affordable model for easier tasks" in the model list of Codex 0.170.0.
        model: 'gpt-6-luna',
        reasoningEffort: 'low',
        timeoutMs: CODE_AGENT_TIMEOUT_MS,
    };
    const claudeCode = {
        name: 'claude-code',
        client: claudeCodeClient,
        model: 'haiku',
        reasoningEffort: undefined,
        timeoutMs: CODE_AGENT_TIMEOUT_MS,
    };
    const chatCompletionProviders = LLM_SERVER_URL
        ? [
            LLM_SERVER_PROVIDER,
            OPENROUTER_PROVIDER,
        ]
        : [OPENROUTER_PROVIDER];

    return [
        ...[
            codex,
            claudeCode,
        ].map((provider): LlmProvider => {
            return {
                name: provider.name,
                requestJson: (request) => requestPromptApi({
                    provider,
                    request,
                }),
            };
        }),
        ...chatCompletionProviders.filter(({ enabled }) => enabled).map(fromChatCompletionProvider),
    ];
}
