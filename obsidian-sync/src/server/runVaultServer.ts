import Fastify, { type FastifyInstance } from 'fastify';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer';
import { watchTlsCredentials } from 'senaev-utils/src/utils/mtls/watchTlsCredentials';

import { logger } from '../logger';
import { PUBLIC_DIR } from '../vaultPaths';

import { createPublishedFilesServer } from './createPublishedFilesServer';
import { registerProtectedVaultRoutes } from './registerVaultRoutes';

const HOST = '0.0.0.0';
const PROTECTED_PORT = 8443;
const PUBLISHED_FILES_PORT = 8444;

/**
 * Starts the two vault HTTPS servers and resolves once both accept connections. Both are mTLS
 * with the same certificate; there is no plain HTTP port.
 *
 * The protected API and vault metrics are on 8443 (cluster-helper, vmagent). The published notes
 * and files are on 8444, for nextjs-app only: an allowlist covers a whole listener, and the
 * public-facing site must not reach the vault API.
 */
export async function runVaultServer(): Promise<{ close: () => Promise<void> }> {
    const certificates = await watchTlsCredentials({ logger });
    const protectedServer = createMtlsFastifyServer({
        Fastify,
        logger,
        credentials: certificates.credentials,
    });
    const publishedFilesServer = createPublishedFilesServer(certificates.credentials);

    // Only the raw server type (HTTPS) differs from the plain instance; the routes do not use it.
    registerProtectedVaultRoutes(protectedServer as unknown as FastifyInstance);

    await Promise.all([
        protectedServer.listen({
            port: PROTECTED_PORT,
            host: HOST,
        }),
        publishedFilesServer.listen({
            port: PUBLISHED_FILES_PORT,
            host: HOST,
        }),
    ]);
    logger.info({
        protectedPort: PROTECTED_PORT,
        publishedFilesPort: PUBLISHED_FILES_PORT,
        publicDir: PUBLIC_DIR,
    }, '✅ Vault servers listening');

    return {
        close: async () => {
            certificates.stop();
            await Promise.all([
                protectedServer.close(),
                publishedFilesServer.close(),
            ]);
        },
    };
}
