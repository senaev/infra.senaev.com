import Fastify, { type FastifyInstance } from 'fastify';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer';
import type { TlsCredentials } from 'senaev-utils/src/utils/mtls/tlsCredentials';
import type { Signal } from 'senaev-utils/src/utils/Signal/Signal';
import { isString } from 'senaev-utils/src/utils/String/isString';

import { logger } from './logger';
import { ALLOWED_CALLERS } from './MTLS_CLIENTS';
import { PromptRunner } from './runPrompt';

const MAX_PROMPT_LENGTH = 100_000;

/** The prompt API for the services in `ALLOWED_CALLERS` only, with their client certificates. */
export function createPromptApiMtlsServer(credentials: Signal<TlsCredentials>, runPrompt: PromptRunner) {
    const server = createMtlsFastifyServer({
        Fastify,
        logger,
        credentials,
        allowedCallers: ALLOWED_CALLERS,
        logController: undefined,
    });

    // Only the raw server type (HTTPS) differs from the plain instance; the routes do not use it.
    registerPromptApiRoutes(server as unknown as FastifyInstance, runPrompt);

    return server;
}

/**
 * `POST /run` with `{ "prompt": "..." }` runs the prompt and answers with the result when the
 * run ends. One run at a time: another request during a run gets 409.
 */
export function registerPromptApiRoutes(server: FastifyInstance, runPrompt: PromptRunner): void {
    let running = false;

    server.post<{ Body: unknown }>('/run', async (request, reply) => {
        const body = request.body as { prompt?: unknown } | null;
        const prompt = body?.prompt;

        if (!isString(prompt) || prompt.trim() === '' || prompt.length > MAX_PROMPT_LENGTH) {
            return reply.code(400).send({
                status: 'error',
                message: `The body must be { "prompt": "<text up to ${MAX_PROMPT_LENGTH} characters>" }`,
            });
        }

        if (running) {
            return reply.code(409).send({
                status: 'error',
                message: 'Another prompt is running',
            });
        }

        running = true;
        logger.info({ promptLength: prompt.length }, '🆕 Running a prompt');

        try {
            const result = await runPrompt(prompt);

            logger.info({
                isError: result.isError,
                durationMs: result.durationMs,
                numTurns: result.numTurns,
                costUsd: result.costUsd,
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
            running = false;
        }
    });
}
