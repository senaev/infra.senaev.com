import { isString } from 'senaev-utils/src/utils/String/isString';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';

/** An OpenAI-compatible `/chat/completions` endpoint and the model to ask there. */
export type ChatCompletionEndpoint = {
    name: string;
    url: string;
    model: string;
    headers: Record<string, string>;
    maxTokens: number | null;
};

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export type JsonSchemaFormat = { name: string; schema: JsonObject };

type ChatCompletionResponse = {
    choices?: Array<{
        message?: {
            content?: string;
        };
    }>;
};

/**
 * Sends one request to an OpenAI-compatible `/chat/completions` endpoint with a JSON schema
 * response format, and returns the raw message content.
 */
export async function requestChatCompletion({
    endpoint,
    messages,
    jsonSchema,
    timeoutMs,
    signal,
}: {
    endpoint: ChatCompletionEndpoint;
    messages: ChatMessage[];
    jsonSchema: JsonSchemaFormat;
    timeoutMs: number;
    /** Stops the request early, for example on shutdown. */
    signal: AbortSignal | undefined;
}): Promise<string> {
    // An abort listener does not fire for a signal that has already aborted.
    signal?.throwIfAborted();

    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
        controller.abort(new Error(`${endpoint.name} request timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    const abortRequest = () => controller.abort(signal?.reason);

    signal?.addEventListener('abort', abortRequest, { once: true });

    try {
        const response = await fetch(endpoint.url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...endpoint.headers,
            },
            body: JSON.stringify({
                model: endpoint.model,
                temperature: 0,
                ...endpoint.maxTokens !== null && { max_tokens: endpoint.maxTokens },
                messages,
                response_format: {
                    type: 'json_schema',
                    json_schema: {
                        strict: true,
                        ...jsonSchema,
                    },
                },
            }),
            signal: controller.signal,
        });

        if (!response.ok) {
            throw new Error(`${endpoint.name} request failed: ${response.status} ${await response.text()}`);
        }

        const data = (await response.json()) as ChatCompletionResponse;
        const content = data.choices?.[0]?.message?.content;

        if (!isString(content)) {
            throw new Error(`${endpoint.name} response did not contain message content`);
        }

        return content;
    } catch (error) {
        if (controller.signal.aborted) {
            throw controller.signal.reason;
        }

        throw error;
    } finally {
        clearTimeout(timeoutId);
        signal?.removeEventListener('abort', abortRequest);
    }
}
