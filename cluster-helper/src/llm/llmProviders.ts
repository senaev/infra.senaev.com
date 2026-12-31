import { OPENROUTER_API_KEY, API_DOMAIN } from '../env';

import {
    type ChatCompletionEndpoint, type ChatMessage, type JsonSchemaFormat, requestChatCompletion,
} from './requestChatCompletion';

/** An LLM that answers with the JSON text of `jsonSchema`, or throws. */
export type LlmProvider = {
    name: string;
    requestJson: (request: { messages: ChatMessage[]; jsonSchema: JsonSchemaFormat }) => Promise<string>;
};

export const OPENROUTER_TIMEOUT_MS = 60_000;

const OPENROUTER_ENDPOINT: ChatCompletionEndpoint = {
    name: 'openrouter',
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

export const OPENROUTER_PROVIDER: LlmProvider = {
    name: OPENROUTER_ENDPOINT.name,
    requestJson: ({ messages, jsonSchema }) => requestChatCompletion({
        endpoint: OPENROUTER_ENDPOINT,
        messages,
        jsonSchema,
    }),
};
