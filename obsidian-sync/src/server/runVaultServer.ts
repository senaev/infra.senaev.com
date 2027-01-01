import Fastify, { type FastifyInstance } from 'fastify';
import { CLUSTER_HELPER } from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';
import { createMtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import { getMtlsUrl } from 'senaev-utils/src/utils/mtls/mtlsName';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer';
import { watchTlsCredentials } from 'senaev-utils/src/utils/mtls/watchTlsCredentials';

import { watchDiaryTrackingItemsMessages } from '../diary-tracking-items/watchDiaryTrackingItemsMessages';
import { logger } from '../logger';
import type { ServerIndex } from '../vault-store/ServerIndex';
import type { SyncMetrics } from '../sync-server/syncMetrics';
import type { VaultStore } from '../vault-store/VaultStore';
import { createVaultToolsConfig } from '../vault-tools/vaultToolsConfig';

import { ALL_CALLERS } from './MTLS_CLIENTS';
import { registerVaultServerRoutes } from './registerVaultRoutes';

const HOST = '0.0.0.0';
const PORT = 8443;

/**
 * Starts the vault HTTPS server (mTLS, no plain HTTP port) and resolves once it accepts
 * connections. Every caller uses this one port; each route group checks the name in the
 * caller's certificate: see `registerVaultServerRoutes`.
 *
 * The same certificate is the client certificate for cluster-helper, which hears about the changes
 * of the daily notes with a diary tracking items message.
 */
export async function runVaultServer({
    store, index, syncMetrics, syncToken,
}: {
    store: VaultStore;
    index: ServerIndex;
    syncMetrics: SyncMetrics;
    syncToken: string;
}): Promise<{ close: () => Promise<void> }> {
    const certificates = await watchTlsCredentials({ logger });
    const diaryFiles = store.createFileManagerForSource('diary');
    const clusterHelper = createMtlsClient({
        origin: getMtlsUrl(CLUSTER_HELPER),
        credentials: certificates.credentials,
        responseTimeoutMs: undefined,
    });
    const diaryTrackingItemsWatch = watchDiaryTrackingItemsMessages({
        config: createVaultToolsConfig(diaryFiles),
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
        store,
        index,
        syncMetrics,
        syncToken,
        diaryTrackingItemsWatch,
    });

    await server.listen({
        port: PORT,
        host: HOST,
    });
    logger.info({ port: PORT }, '✅ Vault server listening');

    return {
        close: async () => {
            diaryTrackingItemsWatch.stop();
            await server.close();
            await clusterHelper.close();
            certificates.stop();
        },
    };
}
