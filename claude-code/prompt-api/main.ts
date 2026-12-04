import { mkdir } from 'node:fs/promises';

import Fastify from 'fastify';
import { requireEnv } from 'senaev-utils/src/utils/env/requireEnv/requireEnv';
import { createHealthServer } from 'senaev-utils/src/utils/http/createHealthServer';
import { watchTlsCredentials } from 'senaev-utils/src/utils/mtls/watchTlsCredentials';
import { createShutdownController } from 'senaev-utils/src/utils/process/createShutdownController';

import { logger } from './logger';
import { createPromptRunner, spawnClaude } from './runPrompt';
import { createPromptApiMtlsServer } from './server';

const HOST = '0.0.0.0';
/** The prompt API, behind mTLS: only the services in `ALLOWED_CALLERS`. */
const MTLS_PORT = 8443;
/** Only `/health`, for the readiness probe: the kubelet cannot present a client certificate. */
const HEALTH_PORT = 8081;
// A job search round searches the web and writes notes, which can take a while; n8n waits as long.
const RUN_TIMEOUT_MS = 60 * 60 * 1000;
// The working folder of the runs, next to /code but apart from it: their session history
// (~/.claude/projects/-prompt-api, kept in HOME) stays apart from the Remote Control sessions, and
// files a run writes without a full path do not land in the repositories. The folder is in the
// container, so these files are lost on restart. It does not limit access.
const RUN_DIRECTORY = '/prompt-api';

const promptRunner = createPromptRunner({
    spawnClaude,
    model: requireEnv('CLAUDE_CODE_MODEL'),
    timeoutMs: RUN_TIMEOUT_MS,
});
const subscribeShutdown = createShutdownController(
    process,
    (error) => logger.error(error, '❌ Prompt API shutdown failed')
);

async function main(): Promise<void> {
    await mkdir(RUN_DIRECTORY, { recursive: true });
    process.chdir(RUN_DIRECTORY);

    const certificates = await watchTlsCredentials({ logger });

    subscribeShutdown(() => certificates.stop());

    // Separate Fastify instances: no prompt route can be reached over plain HTTP.
    const apiServer = createPromptApiMtlsServer(certificates.credentials, promptRunner);
    const healthServer = createHealthServer({
        Fastify,
        logger,
    });

    subscribeShutdown(async () => {
        await Promise.all([
            apiServer.close(),
            healthServer.close(),
        ]);
    });

    await Promise.all([
        apiServer.listen({
            port: MTLS_PORT,
            host: HOST,
        }),
        healthServer.listen({
            port: HEALTH_PORT,
            host: HOST,
        }),
    ]);
    logger.info({
        mtlsPort: MTLS_PORT,
        healthPort: HEALTH_PORT,
    }, '✅ Prompt API listening');
}

// A failed start is an unhandled rejection: Node prints it and exits with 1.
void main();
