import type { Server as HttpsServer } from 'node:https';

import Fastify, { type FastifyInstance, type RawServerBase } from 'fastify';
import { createHealthServer } from 'senaev-utils/src/utils/http/createHealthServer';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer';
import { registerMtlsCallerAllowlist } from 'senaev-utils/src/utils/mtls/registerMtlsCallerAllowlist';
import type { TlsCredentials } from 'senaev-utils/src/utils/mtls/tlsCredentials';
import type { Signal } from 'senaev-utils/src/utils/Signal/Signal';
import { isBoolean } from 'senaev-utils/src/types/Boolean';
import { isString } from 'senaev-utils/src/utils/String/isString';

import { ALLOWED_CALLERS } from './callers';
import { logger } from './logger';
import {
    type PromptRequest, type PromptRunner, REASONING_EFFORTS, type ReasoningEffort,
} from './runCodex';

const MAX_PROMPT_LENGTH = 100_000;
const MAX_MODEL_LENGTH = 100;
// The shortest time limit a request may ask for: a shorter run cannot even start the CLI.
const MIN_TIMEOUT_MS = 1000;
// A model name, such as `gpt-6-luna`. It goes to the command line as one argument; the first
// character is not `-`, so it is never read as an option.
const MODEL_PATTERN = /^[\w.[\]][\w.:/[\]-]*$/;

function isModel(value: unknown): value is string {
    return isString(value) && value.length <= MAX_MODEL_LENGTH && MODEL_PATTERN.test(value);
}

function isTimeoutMs(value: unknown, maxTimeoutMs: number): value is number {
    return Number.isInteger(value) && (value as number) >= MIN_TIMEOUT_MS && (value as number) <= maxTimeoutMs;
}

/** Shared by the listeners of one process: one run at a time, whichever port it came from. */
export type PromptRunLock = { running: boolean };

function isReasoningEffort(value: unknown): value is ReasoningEffort {
    return REASONING_EFFORTS.includes(value as ReasoningEffort);
}

/**
 * Reads `{ "prompt": "...", "model"?: "...", "reasoningEffort"?: "...", "timeoutMs"?: <ms>, "withoutTools"?: true }`.
 * Returns the request, or the message of the 400 answer.
 */
export function parsePromptRequest(body: unknown, maxTimeoutMs: number): PromptRequest | string {
    const {
        prompt, model, reasoningEffort, timeoutMs, withoutTools,
    } = (body ?? {}) as Record<string, unknown>;

    if (!isString(prompt) || prompt.trim() === '' || prompt.length > MAX_PROMPT_LENGTH) {
        return `The body must be { "prompt": "<text up to ${MAX_PROMPT_LENGTH} characters>" }`;
    }

    if (model !== undefined && !isModel(model)) {
        return 'model must be a model name, such as "gpt-6-luna"';
    }

    if (reasoningEffort !== undefined && !isReasoningEffort(reasoningEffort)) {
        return `reasoningEffort must be one of ${REASONING_EFFORTS.join(', ')}`;
    }

    if (timeoutMs !== undefined && !isTimeoutMs(timeoutMs, maxTimeoutMs)) {
        return `timeoutMs must be an integer from ${MIN_TIMEOUT_MS} to ${maxTimeoutMs}`;
    }

    if (withoutTools !== undefined && !isBoolean(withoutTools)) {
        return 'withoutTools must be true or false';
    }

    return {
        prompt,
        model,
        reasoningEffort,
        timeoutMs,
        withoutTools: withoutTools ?? false,
    };
}

/**
 * `POST /run` runs the prompt and answers with the result when the run ends. One run at a time
 * for all listeners that share `lock`: another request during a run gets 409.
 */
function registerRunRoute<RawServer extends RawServerBase>(
    server: FastifyInstance<RawServer>,
    {
        runPrompt, lock, maxTimeoutMs,
    }: { runPrompt: PromptRunner; lock: PromptRunLock; maxTimeoutMs: number }
): void {
    server.post<{ Body: unknown }>('/run', async (request, reply) => {
        const promptRequest = parsePromptRequest(request.body, maxTimeoutMs);

        if (isString(promptRequest)) {
            return reply.code(400).send({
                status: 'error',
                message: promptRequest,
            });
        }

        if (lock.running) {
            return reply.code(409).send({
                status: 'error',
                message: 'Another prompt is running',
            });
        }

        lock.running = true;
        logger.info({
            promptLength: promptRequest.prompt.length,
            model: promptRequest.model,
            reasoningEffort: promptRequest.reasoningEffort,
            timeoutMs: promptRequest.timeoutMs,
            withoutTools: promptRequest.withoutTools,
        }, '🆕 Running a prompt');

        try {
            const result = await runPrompt(promptRequest);

            logger.info({
                isError: result.isError,
                durationMs: result.durationMs,
                numTurns: result.numTurns,
                resultLength: result.result.length,
            }, result.isError ? '⚠️ The prompt ended with an error' : '✅ The prompt finished');

            return reply.code(result.isError ? 502 : 200).send({
                status: result.isError ? 'error' : 'ok',
                ...result,
            });
        } catch (error) {
            logger.error(error, '❌ Could not run the prompt');

            return reply.code(502).send({
                status: 'error',
                message: error instanceof Error ? error.message : String(error),
            });
        } finally {
            lock.running = false;
        }
    });
}

export type PromptApiOptions = {
    runPrompt: PromptRunner;
    lock: PromptRunLock;
    /** The longest run a request may ask for, and the limit of a request that asks for none. */
    maxTimeoutMs: number;
};

/**
 * Plain HTTP: `/health` for the kubelet and `/run` for n8n, which has no client certificate.
 * Only n8n reaches this port (NetworkPolicy), so there is no token.
 */
export function createPromptApiServer(options: PromptApiOptions) {
    const server = createHealthServer({
        Fastify,
        logger,
    });

    registerRunRoute(server, options);

    return server;
}

/** `/run` behind mTLS, for the services in `ALLOWED_CALLERS`. */
export function createPromptApiMtlsServer(
    credentials: Signal<TlsCredentials>,
    options: PromptApiOptions
): FastifyInstance<HttpsServer> {
    const server = createMtlsFastifyServer({
        Fastify,
        logger,
        credentials,
    });

    registerMtlsCallerAllowlist(server, ALLOWED_CALLERS);
    registerRunRoute(server, options);

    return server;
}
