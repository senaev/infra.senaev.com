import type { FastifyInstance } from 'fastify';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';

import { logger } from './logger';
import { PromptRunner } from './runPrompt';

const MAX_PROMPT_LENGTH = 100_000;

/**
 * `POST /run` with `{ "prompt": "...", "jsonSchema": { ... } }` runs the prompt and answers with
 * the result when the run ends; `jsonSchema`, the schema of the answer, is optional. One run at a
 * time: another request during a run gets 409.
 * The server is the mTLS one (`main.ts`), so only the services in `ALLOWED_CALLERS` reach it.
 */
export function registerPromptApiRoutes(server: Pick<FastifyInstance, 'post'>, runPrompt: PromptRunner): void {
    let running = false;

    server.post<{ Body: unknown }>('/run', async (request, reply) => {
        const body = request.body as { prompt?: unknown; jsonSchema?: unknown } | null;
        const prompt = body?.prompt;
        const jsonSchema = body?.jsonSchema;

        const isPromptValid = isString(prompt) && prompt.trim() !== '' && prompt.length <= MAX_PROMPT_LENGTH;
        const isSchemaValid = jsonSchema === undefined || isObject(jsonSchema);

        if (!isPromptValid || !isSchemaValid) {
            return reply.code(400).send({
                status: 'error',
                message: `The body must be { "prompt": "<text up to ${MAX_PROMPT_LENGTH} characters>", "jsonSchema": <an optional JSON Schema object> }`,
            });
        }

        if (running) {
            return reply.code(409).send({
                status: 'error',
                message: 'Another prompt is running',
            });
        }

        running = true;
        logger.info({
            promptLength: prompt.length,
            withJsonSchema: jsonSchema !== undefined,
        }, '🆕 Running a prompt');

        // The caller dropped the request, for example on its restart: nobody would read the
        // answer, so the run stops and the next request does not get 409.
        const controller = new AbortController();

        reply.raw.on('close', () => {
            if (!reply.raw.writableFinished) {
                controller.abort();
            }
        });

        try {
            const result = await runPrompt({
                prompt,
                jsonSchema,
            }, controller.signal);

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
            if (controller.signal.aborted) {
                logger.warn('🛑 The caller dropped the request, so the run was stopped');
            } else {
                logger.error(error, '❌ Could not run the prompt');
            }

            return reply.code(502).send({
                status: 'error',
                message: error instanceof Error ? error.message : String(error),
            });
        } finally {
            running = false;
        }
    });
}
