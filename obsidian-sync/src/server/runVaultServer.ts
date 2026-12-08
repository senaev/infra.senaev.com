import Fastify, { type FastifyInstance } from 'fastify';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer';
import { watchTlsCredentials } from 'senaev-utils/src/utils/mtls/watchTlsCredentials';

import { logger } from '../logger';
import { PUBLIC_DIR } from '../vaultPaths';

import { ALL_CALLERS } from './MTLS_CLIENTS';
import { registerVaultServerRoutes } from './registerVaultRoutes';

const HOST = '0.0.0.0';
const PORT = 8443;

/**
 * Starts the vault HTTPS server (mTLS, no plain HTTP port) and resolves once it accepts
 * connections. Every caller uses this one port; each route group checks the name in the
 * caller's certificate: see `registerVaultServerRoutes`.
 */
export async function runVaultServer(): Promise<{ close: () => Promise<void> }> {
    const certificates = await watchTlsCredentials({ logger });
    const server = createMtlsFastifyServer({
        Fastify,
        logger,
        credentials: certificates.credentials,
        allowedCallers: ALL_CALLERS,
        logController: undefined,
    });

    // Only the raw server type (HTTPS) differs from the plain instance; the routes do not use it.
    await registerVaultServerRoutes(server as unknown as FastifyInstance);

    await server.listen({
        port: PORT,
        host: HOST,
    });
    logger.info({
        port: PORT,
        publicDir: PUBLIC_DIR,
    }, '✅ Vault server listening');

    return {
        close: async () => {
            certificates.stop();
            await server.close();
        },
    };
}
