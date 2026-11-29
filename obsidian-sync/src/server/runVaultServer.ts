import Fastify, { type FastifyInstance } from 'fastify';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer';
import { watchTlsCredentials } from 'senaev-utils/src/utils/mtls/watchTlsCredentials';

import { logger } from '../logger';
import { PUBLIC_DIR } from '../vaultPaths';

import { registerPublicFileRoutes } from './registerPublicFileRoutes';
import { registerMetricsVaultRoutes, registerProtectedVaultRoutes } from './registerVaultRoutes';

const HOST = '0.0.0.0';
const PROTECTED_PORT = 8443;
const METRICS_PORT = 8445;
// TODO: remove this plain HTTP port once the checked-in nextjs-app deployment uses mTLS, see
// projects/2026-11-15-11-00-inter-service-certificate-authentication/README.md
const PUBLIC_PORT = 8080;

/**
 * Starts the vault listeners and resolves once all accept connections.
 *
 * The protected API (everything that reads or edits the vault) is on 8443 behind mTLS. The
 * published-file listener is on 8080. The metrics listener is on 8445 behind mTLS.
 */
export async function runVaultServer(): Promise<{ close: () => Promise<void> }> {
    const certificates = await watchTlsCredentials({ logger });
    const protectedServer = createMtlsFastifyServer({
        Fastify,
        logger,
        credentials: certificates.credentials,
    });
    const publicServer = Fastify({
        loggerInstance: logger,
    });

    const metricsServer = createMtlsFastifyServer({
        Fastify,
        logger,
        credentials: certificates.credentials,
    });

    // The route registrars do not use the raw HTTPS server type.
    registerProtectedVaultRoutes(protectedServer as unknown as FastifyInstance);
    registerPublicFileRoutes(publicServer);
    registerMetricsVaultRoutes(metricsServer as unknown as FastifyInstance);

    await Promise.all([
        protectedServer.listen({
            port: PROTECTED_PORT,
            host: HOST,
        }),
        metricsServer.listen({
            port: METRICS_PORT,
            host: HOST,
        }),
        publicServer.listen({
            port: PUBLIC_PORT,
            host: HOST,
        }),
    ]);
    logger.info({
        protectedPort: PROTECTED_PORT,
        publicPort: PUBLIC_PORT,
        metricsPort: METRICS_PORT,
        publicDir: PUBLIC_DIR,
    }, '✅ Vault servers listening');

    return {
        close: async () => {
            certificates.stop();
            await Promise.all([
                protectedServer.close(),
                publicServer.close(),
                metricsServer.close(),
            ]);
        },
    };
}
