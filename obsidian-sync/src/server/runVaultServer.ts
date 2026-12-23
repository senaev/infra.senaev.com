import Fastify, { type FastifyInstance } from 'fastify';
import { createMtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer';
import { watchTlsCredentials } from 'senaev-utils/src/utils/mtls/watchTlsCredentials';

import { watchDiaryTrackingItemsMessages } from '../diary-tracking-items/watchDiaryTrackingItemsMessages';
import { OBSIDIAN_VAULT_PATH } from '../env';
import { logger } from '../logger';
import { VaultStore } from '../vault-store/VaultStore';
import { createVaultToolsConfig } from '../vault-tools/vaultToolsConfig';
import { PUBLIC_DIR } from '../vaultPaths';

import { ALL_CALLERS } from './MTLS_CLIENTS';
import { registerVaultServerRoutes } from './registerVaultRoutes';

const HOST = '0.0.0.0';
const PORT = 8443;

// Must match the DNS name in cluster-helper's certificate.
const CLUSTER_HELPER_URL = 'https://cluster-helper.senaev-com.svc.cluster.local:8443';

/**
 * Starts the vault HTTPS server (mTLS, no plain HTTP port) and resolves once it accepts
 * connections. Every caller uses this one port; each route group checks the name in the
 * caller's certificate: see `registerVaultServerRoutes`.
 *
 * The same certificate is the client certificate for cluster-helper, which hears about the changes
 * of the daily notes with a diary tracking items message.
 */
export async function runVaultServer(): Promise<{ close: () => Promise<void> }> {
    const certificates = await watchTlsCredentials({ logger });
    const store = new VaultStore(OBSIDIAN_VAULT_PATH);
    const mcpFiles = store.createFileManagerForSource('mcp');
    const config = createVaultToolsConfig(OBSIDIAN_VAULT_PATH, mcpFiles);
    const clusterHelper = createMtlsClient({
        origin: CLUSTER_HELPER_URL,
        credentials: certificates.credentials,
        responseTimeoutMs: undefined,
    });
    const diaryTrackingItemsWatch = watchDiaryTrackingItemsMessages({
        config,
        clusterHelper,
    });
    const server = createMtlsFastifyServer({
        Fastify,
        logger,
        credentials: certificates.credentials,
        allowedCallers: ALL_CALLERS,
        logController: undefined,
    });

    // Only the raw server type (HTTPS) differs from the plain instance; the routes do not use it.
    await registerVaultServerRoutes(server as unknown as FastifyInstance, {
        config,
        store,
        diaryTrackingItemsWatch,
    });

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
            diaryTrackingItemsWatch.stop();
            await server.close();
            await clusterHelper.close();
            certificates.stop();
        },
    };
}
