import Fastify, { type FastifyInstance } from 'fastify';
import type { Signal } from 'senaev-utils/src/utils/Signal/Signal';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer';
import { registerMtlsCallerAllowlist } from 'senaev-utils/src/utils/mtls/registerMtlsCallerAllowlist';
import type { TlsCredentials } from 'senaev-utils/src/utils/mtls/tlsCredentials';

import { logger } from '../logger';

import { PUBLISHED_FILE_CALLERS } from './callers';
import { registerPublicFileRoutes } from './registerPublicFileRoutes';

/**
 * The mTLS server of the published notes and files (`?note=`, `?file=`), for nextjs-app only. It
 * is its own listener because an allowlist covers a whole listener, and the public-facing site
 * must not reach the vault API of the protected server.
 */
export function createPublishedFilesServer(credentials: Signal<TlsCredentials>): FastifyInstance {
    const server = createMtlsFastifyServer({
        Fastify,
        logger,
        credentials,
    });

    // First, so the check covers the routes below and the 404 handler.
    registerMtlsCallerAllowlist(server, PUBLISHED_FILE_CALLERS);
    // Only the raw server type (HTTPS) differs from the plain instance; the routes do not use it.
    const fastifyServer = server as unknown as FastifyInstance;

    registerPublicFileRoutes(fastifyServer);

    return fastifyServer;
}
