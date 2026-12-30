import { mkdir } from 'node:fs/promises';

import Fastify, { type FastifyInstance } from 'fastify';
import { isClaudeChatId } from 'senaev-utils/src/promptApi/chatMessageContract';
import { registerChatMessageRoute } from 'senaev-utils/src/promptApi/registerChatMessageRoute';
import { registerPromptApiRoutes } from 'senaev-utils/src/promptApi/registerPromptApiRoutes';
import { requireEnv } from 'senaev-utils/src/utils/env/requireEnv/requireEnv';
import { createHealthServer } from 'senaev-utils/src/utils/http/createHealthServer';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer';
import { CLUSTER_HELPER } from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';
import { watchTlsCredentials } from 'senaev-utils/src/utils/mtls/watchTlsCredentials';
import { createShutdownController } from 'senaev-utils/src/utils/process/createShutdownController';

import { logger } from './logger';
import { createPromptRunner, spawnClaude } from './runClaude';
import { createChatMessageSender } from './sendChatMessage';

const HOST = '0.0.0.0';
// `/run` and `/chat-message`, behind mTLS: only cluster-helper may call it.
const MTLS_PORT = 8443;
// Plain HTTP with only `/health`, for the kubelet, which cannot present a certificate.
const HEALTH_PORT = 8081;
// A job search round searches the web and writes notes, which can take a while; cluster-helper waits as long.
const RUN_TIMEOUT_MS = 60 * 60 * 1000;
const SEND_TIMEOUT_MS = 60 * 1000;
// The working folder of the runs, next to /code but apart from it: their session history
// (~/.claude/projects/-prompt-api, kept in HOME) stays apart from the Remote Control sessions, and
// files a run writes without a full path do not land in the repositories. The folder is in the
// container, so these files are lost on restart. It does not limit access.
const RUN_DIRECTORY = '/prompt-api';

const subscribeShutdown = createShutdownController(
    process,
    (error) => logger.error(error, '❌ Prompt API shutdown failed')
);

async function main(): Promise<void> {
    await mkdir(RUN_DIRECTORY, { recursive: true });
    process.chdir(RUN_DIRECTORY);

    const certificates = await watchTlsCredentials({ logger });

    subscribeShutdown(() => certificates.stop());

    const promptRunner = createPromptRunner({
        spawnClaude,
        model: requireEnv('CLAUDE_CODE_MODEL'),
        timeoutMs: RUN_TIMEOUT_MS,
    });
    const mtlsServer = createMtlsFastifyServer({
        Fastify,
        logger,
        credentials: certificates.credentials,
        allowedCallers: [CLUSTER_HELPER],
        logController: undefined,
    });

    // Only the raw server type (HTTPS) differs from the plain instance; the routes do not use it.
    const server = mtlsServer as unknown as FastifyInstance;

    registerPromptApiRoutes({
        server,
        runPrompt: promptRunner,
        logger,
    });
    registerChatMessageRoute({
        server,
        sendChatMessage: createChatMessageSender({
            spawnClaude,
            timeoutMs: SEND_TIMEOUT_MS,
        }),
        logger,
        isChatId: isClaudeChatId,
        chatIdExample: 'session_...',
    });

    const healthServer = createHealthServer({
        Fastify,
        logger,
    });

    subscribeShutdown(() => Promise.all([
        mtlsServer.close(),
        healthServer.close(),
    ]));

    await Promise.all([
        mtlsServer.listen({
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
