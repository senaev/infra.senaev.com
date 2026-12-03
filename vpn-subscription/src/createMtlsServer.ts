import Fastify, { type FastifyPluginAsync } from 'fastify';
import type { Signal } from 'senaev-utils/src/utils/Signal/Signal';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer';
import type { TlsCredentials } from 'senaev-utils/src/utils/mtls/tlsCredentials';

import { ALLOWED_CALLERS } from './MTLS_CLIENTS';
import { logger } from './logger';
import { logController, logServerError } from './requestLogging';

/**
 * The subscription routes for Traefik, which presents its client certificate of the internal CA.
 * Every other caller is refused. Like the plain server, it logs no requests: the path holds the
 * subscription secret.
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
