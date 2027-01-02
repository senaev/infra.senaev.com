import type { IncomingMessage, ServerResponse } from 'node:http';

import Fastify, {
    type FastifyBaseLogger, type FastifyInstance, LogController,
} from 'fastify';
import type { ValueSignal } from 'senaev-utils/src/utils/ValueSignal/ValueSignal';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer';
import { createMtlsScopeForFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsScopeForFastifyServer';
import { TRAEFIK, VMAGENT } from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';
import type { TlsCredentials } from 'senaev-utils/src/utils/mtls/tlsCredentials';

import { ALLOWED_CALLERS } from './MTLS_CLIENTS';

/** The request handler of Next (`app.getRequestHandler()`), or a stand-in in the tests. */
export type NextRequestHandler = (request: IncomingMessage, response: ServerResponse) => Promise<void>;

// Every page would log twice (incoming, completed); Next and the metrics already cover them.
const logController = new LogController({ disableRequestLogging: true });

function registerNextHandler(scope: FastifyInstance, method: 'GET' | 'ALL', path: string, handle: NextRequestHandler) {
    const handler = async (request: { raw: IncomingMessage }, reply: { hijack: () => void; raw: ServerResponse }) => {
        // Next writes the response itself, on the raw objects.
        reply.hijack();
        await handle(request.raw, reply.raw);
    };

    if (method === 'GET') {
        scope.get(path, handler);
    } else {
        scope.all(path, handler);
    }
}

/**
 * The two listeners of nextjs-app.
 *
 * `mtlsServer` serves the site to Traefik, and `/api/metrics` only to vmagent, with their client
 * certificates of the internal CA. Next reads the request body itself, so Fastify must not parse
 * it: every content type is passed through untouched.
 *
 * `healthServer` is plain HTTP with only `GET /api/health`, for the kubelet, which cannot present
 * a client certificate. Nothing else is reachable on it.
 */
export async function createServers({
    handle, credentials, logger,
}: {
    handle: NextRequestHandler;
    credentials: ValueSignal<TlsCredentials>;
    logger: FastifyBaseLogger;
}) {
    const mtlsServer = createMtlsFastifyServer({
        Fastify,
        logger,
        credentials,
        allowedCallers: ALLOWED_CALLERS,
        logController,
    });

    mtlsServer.removeAllContentTypeParsers();
    mtlsServer.addContentTypeParser('*', (_request, _payload, done) => {
        done(null);
    });

    await createMtlsScopeForFastifyServer(mtlsServer, [VMAGENT], (scope) => {
        registerNextHandler(scope, 'GET', '/api/metrics', handle);
    });

    await createMtlsScopeForFastifyServer(mtlsServer, [TRAEFIK], (scope) => {
        registerNextHandler(scope, 'ALL', '/', handle);
        registerNextHandler(scope, 'ALL', '/*', handle);
    });

    const healthServer = Fastify({
        loggerInstance: logger,
        logController,
    });

    registerNextHandler(healthServer, 'GET', '/api/health', handle);

    return {
        mtlsServer,
        healthServer,
    };
}
