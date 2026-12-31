import { OPENROUTER_API_KEY, API_DOMAIN } from '../env';

import {
    type ChatCompletionEndpoint, type ChatMessage, type JsonSchemaFormat, requestChatCompletion,
} from './requestChatCompletion';

/** One request to an LLM provider. */
export type LlmRequest = {
    messages: ChatMessage[];
    jsonSchema: JsonSchemaFormat;
    timeoutMs: number;
    /** Lets the LLM use the tools of its agent: files, shell, MCP servers. */
    toolsEnabled: boolean;
    /** Stops the request early, for example on shutdown. */
    signal: AbortSignal | undefined;
};

/** An LLM that answers with the JSON text of `jsonSchema` within `timeoutMs`, or throws. */
export type LlmProvider = {
    name: string;
    requestJson: (request: LlmRequest) => Promise<string>;
};

const OPENROUTER_ENDPOINT: ChatCompletionEndpoint = {
    name: 'openrouter',
    url: 'https://openrouter.ai/api/v1/chat/completions',
    model: 'google/gemini-3-flash-preview',
    headers: {
        Authorization: `Bearer ${OPENROUTER_API_KEY}`,
        'HTTP-Referer': `https://${API_DOMAIN}`,
        'X-Title': 'senaev.com cluster-helper',
    },
    maxTokens: null,
};

export const OPENROUTER_PROVIDER: LlmProvider = {
    name: OPENROUTER_ENDPOINT.name,
    requestJson: ({
        messages, jsonSchema, timeoutMs, toolsEnabled, signal,
    }) => {
        if (toolsEnabled) {
            return Promise.reject(new Error('openrouter has no tools'));
        }

        return requestChatCompletion({
            endpoint: OPENROUTER_ENDPOINT,
            messages,
            jsonSchema,
            timeoutMs,
            signal,
        });
    },
};
