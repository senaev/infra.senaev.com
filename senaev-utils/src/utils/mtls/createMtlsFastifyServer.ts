import type { Server as HttpsServer } from 'node:https';

import type FastifyFactory from 'fastify';
import type {
    FastifyBaseLogger, FastifyInstance, LogController,
} from 'fastify';

import type { ValueSignal } from '../ValueSignal/ValueSignal';

import { createMtlsServerOptions } from './mtlsServer';
import { registerMtlsAuthentication } from './registerMtlsAuthentication';
import { registerMtlsCallerAllowlist } from './registerMtlsCallerAllowlist';
import { createSecureContextOptions, type TlsCredentials } from './tlsCredentials';

/**
 * HTTPS that accepts only clients with a certificate of the internal CA, and checks on every
 * request that the certificate is still valid (`registerMtlsAuthentication`). A Fastify instance
 * has one listener, and its HTTPS options are fixed when it is created, so the protected routes
 * need an instance of their own.
 *
 * Only `allowedCallers` reach any route, the 404 handler included (`registerMtlsCallerAllowlist`).
 * When route groups have different callers, list them all here and narrow each group with
 * `createMtlsScopeForFastifyServer`.
 *
 * `credentials` comes from `watchTlsCredentials`, which the caller owns and stops. New
 * connections use each renewal; open ones keep the old certificate. Closing the server
 * unsubscribes it.
 *
 * The caller passes `Fastify`: the library imports only its types, so a production install of
 * senaev-utils does not need Fastify, and the service and the library use one copy.
 */
export function createMtlsFastifyServer({
    Fastify, logger, credentials, allowedCallers, bodyLimit, logController,
}: {
    Fastify: typeof FastifyFactory;
    logger: FastifyBaseLogger;
    credentials: ValueSignal<TlsCredentials>;
    /** The DNS names in the client certificates of the services that may call any route. */
    allowedCallers: readonly string[];
    /** Maximum request body size in bytes. When omitted, Fastify uses its own default. */
    bodyLimit?: number;
    /**
     * For example one that turns the request logs off, when a URL can hold a secret. `undefined`
     * keeps Fastify's default request logs.
     */
    logController: LogController | undefined;
}): FastifyInstance<HttpsServer> {
    const value = credentials.getValue();
    const server = Fastify({
        loggerInstance: logger,
        https: createMtlsServerOptions(value),
        ...bodyLimit === undefined ? {} : { bodyLimit },
        ...logController === undefined ? {} : { logController },
    });

    registerMtlsAuthentication(server);
    registerMtlsCallerAllowlist(server, allowedCallers);

    const unsubscribe = credentials.subscribe((renewed) => {
        const secureContextOptions = createSecureContextOptions(renewed);

        server.server.setSecureContext(secureContextOptions);
    });

    server.addHook('onClose', (_instance, done) => {
        unsubscribe();
        done();
    });

    return server;
}
