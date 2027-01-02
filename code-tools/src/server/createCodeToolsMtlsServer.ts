import Fastify, { type FastifyInstance } from 'fastify';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer';
import type { ValueSignal } from 'senaev-utils/src/utils/ValueSignal/ValueSignal';
import type { TlsCredentials } from 'senaev-utils/src/utils/mtls/tlsCredentials';

import { logger } from '../logger';
import type { CodeToolsConfig } from '../tools/codeToolsConfig';

import { ALLOWED_CALLERS } from './MTLS_CLIENTS';
import { registerCodeToolsRoutes } from './registerCodeToolsRoutes';

// code-write accepts up to 500,000 characters, which is up to about 2 MB of UTF-8 in JSON.
export const BODY_LIMIT_BYTES = 4 * 1024 * 1024;

/** Everything the tools can do, for the services in `ALLOWED_CALLERS` only. */
export function createCodeToolsMtlsServer(credentials: ValueSignal<TlsCredentials>, config: CodeToolsConfig) {
    const server = createMtlsFastifyServer({
        Fastify,
        logger,
        credentials,
        allowedCallers: ALLOWED_CALLERS,
        bodyLimit: BODY_LIMIT_BYTES,
        logController: undefined,
    });

    // Only the raw server type (HTTPS) differs from the plain instance; the routes do not use it.
    registerCodeToolsRoutes(server as unknown as FastifyInstance, config);

    return server;
}
