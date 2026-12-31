import Fastify, { type FastifyInstance } from 'fastify';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer';
import { createMtlsScopeForFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsScopeForFastifyServer';
import type { TlsCredentials } from 'senaev-utils/src/utils/mtls/tlsCredentials';
import type { Signal } from 'senaev-utils/src/utils/Signal/Signal';

import { logger } from '../logger';
import type { TranscriberConfig } from '../tools/transcribeTool';
import type { UploadStore } from '../uploads/uploadStore';

import { TOOL_CALLERS, UPLOAD_CALLERS } from './MTLS_CLIENTS';
import { registerToolRoutes } from './registerToolRoutes';
import { registerUploadRoute } from './registerUploadRoute';

// The tool arguments are small: a file comes through the upload route, which streams its body.
const BODY_LIMIT_BYTES: Bytes = 1024 * 1024;

/** The tool routes for cluster-helper and the upload route for Traefik, on one mTLS port. */
export async function createTranscriberServer({
    credentials, config, uploads, mcpDomain,
}: {
    credentials: Signal<TlsCredentials>;
    config: TranscriberConfig;
    uploads: Pick<UploadStore, 'create' | 'receive' | 'claim' | 'release'>;
    mcpDomain: string;
}) {
    const server = createMtlsFastifyServer({
        Fastify,
        logger,
        credentials,
        allowedCallers: [
            ...TOOL_CALLERS,
            ...UPLOAD_CALLERS,
        ],
        bodyLimit: BODY_LIMIT_BYTES,
        logController: undefined,
    });
    // Only the raw server type (HTTPS) differs from the plain instance; the routes do not use it.
    const plainServer = server as unknown as FastifyInstance;

    await createMtlsScopeForFastifyServer(plainServer, TOOL_CALLERS, (scope) => {
        registerToolRoutes(scope, {
            config,
            uploads,
            mcpDomain,
            logger,
        });
    });
    await createMtlsScopeForFastifyServer(plainServer, UPLOAD_CALLERS, (scope) => {
        registerUploadRoute(scope, {
            uploads,
            logger,
        });
    });

    return server;
}
