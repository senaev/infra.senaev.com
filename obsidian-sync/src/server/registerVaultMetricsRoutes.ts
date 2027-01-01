import type { FastifyInstance } from 'fastify';

import type { SyncMetrics } from '../sync-server/syncMetrics';
import { renderVaultInventory } from '../telemetry/vaultInventory';
import type { VaultStore } from '../vault-store/VaultStore';

export function registerVaultMetricsRoutes(
    server: Pick<FastifyInstance, 'get'>,
    { store, syncMetrics }: {
        store: Pick<VaultStore, 'createFileManagerForSource' | 'renderMetrics'>;
        syncMetrics: Pick<SyncMetrics, 'render'>;
    }
): void {
    const files = store.createFileManagerForSource('metrics');

    server.get('/metrics', async (_request, reply) => {
        const inventoryText = await renderVaultInventory(files);
        const storeText = await store.renderMetrics();
        const syncText = await syncMetrics.render();

        reply.type('text/plain; version=0.0.4; charset=utf-8');

        return `${inventoryText}${storeText}${syncText}`;
    });
}
