import Fastify, { type FastifyInstance } from 'fastify';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer';
import { watchTlsCredentials } from 'senaev-utils/src/utils/mtls/watchTlsCredentials';

import { createTelegramDiaryTracking } from '../diary-tracking-items/createTelegramDiaryTracking';
import { logger } from '../logger';
import type { ServerIndex } from '../vault-store/ServerIndex';
import type { SyncMetrics } from '../sync-server/syncMetrics';
import type { VaultStore } from '../vault-store/VaultStore';

import { ALL_CALLERS } from './MTLS_CLIENTS';
import { registerVaultServerRoutes } from './registerVaultRoutes';

const HOST = '0.0.0.0';
const PORT = 8443;

/**
 * Starts the vault HTTPS server (mTLS, no plain HTTP port) and resolves once it accepts
 * connections. Every caller uses this one port; each route group checks the name in the
 * caller's certificate: see `registerVaultServerRoutes`.
 */
export async function runVaultServer({
    store, index, syncMetrics, syncToken, diaryTrackingBotToken,
}: {
    store: VaultStore;
    index: ServerIndex;
    syncMetrics: SyncMetrics;
    syncToken: string;
    diaryTrackingBotToken: string;
}): Promise<{ close: () => Promise<void> }> {
    const certificates = await watchTlsCredentials({ logger });
    const diaryTracking = createTelegramDiaryTracking({
        store,
        token: diaryTrackingBotToken,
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
        sendDiaryTrackingReminder: diaryTracking.send,
    });

    await server.listen({
        port: PORT,
        host: HOST,
    });
    logger.info({ port: PORT }, '✅ Vault server listening');

    const stopDiaryTracking = diaryTracking.start();

    return {
        close: async () => {
            stopDiaryTracking();
            await server.close();
            certificates.stop();
        },
    };
}
