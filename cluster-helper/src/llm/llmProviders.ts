import { isString } from 'senaev-utils/src/utils/String/isString';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';
import { createAbortSignalWithTimeout } from 'senaev-utils/src/utils/Abort/createAbortSignalWithTimeout/createAbortSignalWithTimeout';

import { OPENROUTER_API_KEY, API_DOMAIN } from '../env';

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export type JsonSchemaFormat = { name: string; schema: JsonObject };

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

type ChatCompletionResponse = {
    choices?: Array<{
        message?: {
            content?: string;
        };
    }>;
};

/** OpenRouter `/chat/completions` with a strict JSON schema response format. It has no tools. */
export const OPENROUTER_PROVIDER: LlmProvider = {
    name: 'openrouter',
    requestJson: async ({
        messages, jsonSchema, timeoutMs, toolsEnabled, signal,
    }) => {
        if (toolsEnabled) {
            throw new Error('openrouter has no tools');
        }

        // The signal also stops reading the body.
        const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${OPENROUTER_API_KEY}`,
                'HTTP-Referer': `https://${API_DOMAIN}`,
                'X-Title': 'senaev.com cluster-helper',
            },
            body: JSON.stringify({
                model: 'google/gemini-3-flash-preview',
                temperature: 0,
                messages,
                response_format: {
                    type: 'json_schema',
                    json_schema: {
                        strict: true,
                        ...jsonSchema,
                    },
                },
            }),
            signal: createAbortSignalWithTimeout(timeoutMs, signal),
        });

        if (!response.ok) {
            const text = await response.text();

            throw new Error(`openrouter request failed: ${response.status} ${text}`);
        }

        const data = (await response.json()) as ChatCompletionResponse;
        const content = data.choices?.[0]?.message?.content;

        if (!isString(content)) {
            throw new Error('openrouter response did not contain message content');
        }

        return content;
    },
};
