import Fastify, { type FastifyInstance } from 'fastify';
import type { ValueSignal } from 'senaev-utils/src/utils/ValueSignal/ValueSignal';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer';
import type { TlsCredentials } from 'senaev-utils/src/utils/mtls/tlsCredentials';

import { ALLOWED_CALLERS } from './MTLS_CLIENTS';
import type { ExecutionManager } from './executionManager';
import { logger } from './logger';
import { registerExecutionRoutes } from './registerExecutionRoutes';

export const PORT = 8443;

export function createNodeShellServer(credentials: ValueSignal<TlsCredentials>, manager: Pick<ExecutionManager, 'start' | 'get' | 'stop'>) {
    const server = createMtlsFastifyServer({
        Fastify,
        logger,
        credentials,
        allowedCallers: ALLOWED_CALLERS,
        logController: undefined,
    });

    // Only the raw server type (HTTPS) differs from the plain instance; the routes do not use it.
    registerExecutionRoutes(server as unknown as FastifyInstance, manager);

    return server;
}
