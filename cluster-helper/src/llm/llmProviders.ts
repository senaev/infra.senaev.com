import { OPENROUTER_API_KEY, API_DOMAIN } from '../env';

import {
    type ChatCompletionEndpoint, type ChatMessage, type JsonSchemaFormat, requestChatCompletion,
} from './requestChatCompletion';

/** An LLM that answers with the JSON text of `jsonSchema` within `timeoutMs`, or throws. */
export type LlmProvider = {
    name: string;
    requestJson: (request: {
        messages: ChatMessage[];
        jsonSchema: JsonSchemaFormat;
        timeoutMs: number;
    }) => Promise<string>;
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
        messages, jsonSchema, timeoutMs,
    }) => requestChatCompletion({
        endpoint: OPENROUTER_ENDPOINT,
        messages,
        jsonSchema,
        timeoutMs,
    }),
};
