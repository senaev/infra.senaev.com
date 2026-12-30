import type { FastifyInstance } from 'fastify';
import type { Logger } from 'pino';

import {
    MAX_PROMPT_LENGTH, parsePromptApiRequest, PROMPT_API_RUN_PATH, PROMPT_REASONING_EFFORTS, type PromptRunner,
} from './promptApiContract';

/** Register it on the mTLS server of the service, so only its allowed callers reach it. */
export function registerPromptApiRoutes({
    server, runPrompt, logger,
}: {
    server: Pick<FastifyInstance, 'post'>;
    runPrompt: PromptRunner;
    logger: Pick<Logger, 'info' | 'warn' | 'error'>;
}): void {
    let running = false;

    server.post<{ Body: unknown }>(PROMPT_API_RUN_PATH, async (request, reply) => {
        const promptRequest = parsePromptApiRequest(request.body);

        if (promptRequest === undefined) {
            return reply.code(400).send({
                status: 'error',
                message: `The body must be { "prompt": "<text up to ${MAX_PROMPT_LENGTH} characters>", "jsonSchema": <an optional JSON Schema object>, "sessionId": "<an optional session UUID>", "model": "<an optional model>", "reasoningEffort": "<an optional ${PROMPT_REASONING_EFFORTS.join(' | ')}>", "toolsEnabled": <an optional boolean> }`,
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
            promptLength: promptRequest.prompt.length,
            withJsonSchema: promptRequest.jsonSchema !== undefined,
            inExistingSession: promptRequest.sessionId !== undefined,
            model: promptRequest.model,
            reasoningEffort: promptRequest.reasoningEffort,
            toolsEnabled: promptRequest.toolsEnabled,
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
            const result = await runPrompt(promptRequest, controller.signal);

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
