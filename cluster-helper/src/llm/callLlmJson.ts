import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';

import { logger } from '../logger';

import { jsonErrorPosition } from './jsonErrorPosition';
import type { LlmProvider, LlmRequest } from './llmProviders';

export type LlmAttempt = {
    provider: string;
    durationMs: number;
    error: string | null;
};

export type LlmJsonResult<T> =
    | { value: T; provider: string; attempts: LlmAttempt[] }
    | { value: null; provider: null; attempts: LlmAttempt[] };

/** The parsed answer. Its error never quotes the answer: the error is logged and reported. */
function parseAnswerJson(content: string): unknown {
    try {
        return JSON.parse(content);
    } catch (error) {
        const position = jsonErrorPosition(error);

        throw new Error(position === undefined ? 'the answer is not JSON' : `the answer is not JSON ${position}`);
    }
}

/**
 * LLM provider fallback: asks each provider in order and returns the first answer that `parse` accepts. A provider
 * that fails, times out, or returns JSON that `parse` rejects gives the request to the next one. Throws only when
 * `request.signal` aborts.
 */
export async function callLlmJson<T>({
    providers,
    request,
    parse,
}: {
    providers: LlmProvider[];
    /** The same for each provider; `timeoutMs` is the limit of each one. */
    request: LlmRequest;
    /** Validates the parsed JSON. Throws when the answer is not usable. */
    parse: (value: unknown) => T;
}): Promise<LlmJsonResult<T>> {
    const attempts: LlmAttempt[] = [];

    for (const provider of providers) {
        request.signal?.throwIfAborted();

        const startTime = Date.now();

        logger.info({ provider: provider.name }, '👉 Requesting LLM');

        try {
            const content = await provider.requestJson(request);
            const parseResult = parseAnswerJson(content);
            const value = parse(parseResult);
            const durationMs = Date.now() - startTime;

            attempts.push({
                provider: provider.name,
                durationMs,
                error: null,
            });
            // Never the answer: it can hold personal data, e.g. the companies of the job search.
            logger.info({
                provider: provider.name,
                durationMs,
            }, '✅ Response from LLM');

            return {
                value,
                provider: provider.name,
                attempts,
            };
        } catch (err) {
            // Stopped while this provider ran: not a failure of the provider.
            request.signal?.throwIfAborted();

            const durationMs = Date.now() - startTime;
            const error = stringifyUnknownError(err);

            attempts.push({
                provider: provider.name,
                durationMs,
                error,
            });
            logger.error({
                err,
                provider: provider.name,
                durationMs,
            }, '❌ LLM provider failed');
        }
    }

    return {
        value: null,
        provider: null,
        attempts,
    };
}
