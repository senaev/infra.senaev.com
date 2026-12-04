import Fastify, { type FastifyPluginAsync } from 'fastify';
import type { Signal } from 'senaev-utils/src/utils/Signal/Signal.ts';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer.ts';
import type { TlsCredentials } from 'senaev-utils/src/utils/mtls/tlsCredentials.ts';

import { ALLOWED_CALLERS } from './MTLS_CLIENTS.ts';
import { logger } from './logger.ts';
import { logController, logServerError } from './requestLogging.ts';

/**
 * The subscription routes for Traefik, which presents its client certificate of the internal CA.
 * Every other caller is refused. It logs no requests: the path holds the subscription secret.
 */
export async function createMtlsServer({
    credentials, routes,
}: {
    credentials: Signal<TlsCredentials>;
    routes: FastifyPluginAsync;
}) {
    const server = createMtlsFastifyServer({
        Fastify,
        logger,
        credentials,
        allowedCallers: ALLOWED_CALLERS,
        logController,
    });

    server.setErrorHandler(logServerError);
    await server.register(routes);

    return server;
}
