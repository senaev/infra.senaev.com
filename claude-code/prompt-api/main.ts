import { mkdir } from 'node:fs/promises';

import { requireEnv } from 'senaev-utils/src/utils/env/requireEnv/requireEnv';
import { watchTlsCredentials } from 'senaev-utils/src/utils/mtls/watchTlsCredentials';
import { createShutdownController } from 'senaev-utils/src/utils/process/createShutdownController';

import { logger } from './logger';
import { createPromptRunner, spawnClaude } from './runPrompt';
import {
    createPromptApiMtlsServer, createPromptApiServer, type PromptApiOptions,
} from './server';

const HOST = '0.0.0.0';
// Plain HTTP for n8n and the kubelet, which have no client certificate.
const PORT = 8080;
// The same /run behind mTLS, for cluster-helper (ALLOWED_CALLERS in callers.ts).
const MTLS_PORT = 8443;
// A job search round searches the web and writes notes, which can take a while; n8n waits as long.
const RUN_TIMEOUT_MS = 60 * 60 * 1000;
// The working folder of the runs, next to /code but apart from it: their session history
// (~/.claude/projects/-prompt-api, kept in HOME) stays apart from the Remote Control sessions, and
// files a run writes without a full path do not land in the repositories. The folder is in the
// container, so these files are lost on restart. It does not limit access.
const RUN_DIRECTORY = '/prompt-api';

const promptApiOptions: PromptApiOptions = {
    runPrompt: createPromptRunner({
        spawnClaude,
        model: requireEnv('CLAUDE_CODE_MODEL'),
        timeoutMs: RUN_TIMEOUT_MS,
    }),
    // Both listeners share it: one run at a time, whichever port it came from.
    lock: { running: false },
    maxTimeoutMs: RUN_TIMEOUT_MS,
};
const server = createPromptApiServer(promptApiOptions);

const subscribeShutdown = createShutdownController(
    process,
    (error) => logger.error(error, '❌ Prompt API shutdown failed')
);

subscribeShutdown(() => server.close());

async function main(): Promise<void> {
    await mkdir(RUN_DIRECTORY, { recursive: true });
    process.chdir(RUN_DIRECTORY);

    const certificates = await watchTlsCredentials({ logger });

    subscribeShutdown(() => certificates.stop());

    const mtlsServer = createPromptApiMtlsServer(certificates.credentials, promptApiOptions);

    subscribeShutdown(() => mtlsServer.close());

    await server.listen({
        port: PORT,
        host: HOST,
    });
    await mtlsServer.listen({
        port: MTLS_PORT,
        host: HOST,
    });
    logger.info({
        port: PORT,
        mtlsPort: MTLS_PORT,
    }, '✅ Prompt API listening');
}

// A failed start is an unhandled rejection: Node prints it and exits with 1.
void main();
