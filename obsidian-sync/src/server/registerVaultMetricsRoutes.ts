import type { FastifyInstance } from 'fastify';

import { logger } from '../logger';
import type { SyncMetrics } from '../sync-server/syncMetrics';
import { renderVaultMetrics, scanVaultInventory } from '../telemetry/vaultInventory';
import type { VaultStore } from '../vault-store/VaultStore';

const METRICS_CACHE_MS = 15_000;

export function registerVaultMetricsRoutes(
    server: Pick<FastifyInstance, 'get'>,
    { store, syncMetrics }: {
        store: Pick<VaultStore, 'createFileManagerForSource' | 'renderMetrics'>;
        syncMetrics: Pick<SyncMetrics, 'render'>;
    }
): void {
    const files = store.createFileManagerForSource('metrics');
    let lastScanAt = 0;
    let lastSuccessfulScan = 0;
    let lastMetrics: string | undefined;
    let running: Promise<string> | undefined;

    const inventoryMetrics = (): Promise<string> => {
        if (lastMetrics && Date.now() - lastScanAt < METRICS_CACHE_MS) {
            return Promise.resolve(lastMetrics);
        }

        if (!running) {
            running = scanVaultInventory(files).then((snapshot) => {
                lastSuccessfulScan = snapshot.scannedAt;

                return renderVaultMetrics(snapshot);
            }).catch((error: unknown) => {
                logger.error({ err: error }, '❌ Vault inventory scan failed');

                return [
                    '# HELP obsidian_vault_scan_success Whether the most recent inventory scan succeeded.',
                    '# TYPE obsidian_vault_scan_success gauge',
                    'obsidian_vault_scan_success 0',
                    '# HELP obsidian_vault_last_scan_timestamp_seconds Time of the latest successful scan.',
                    '# TYPE obsidian_vault_last_scan_timestamp_seconds gauge',
                    `obsidian_vault_last_scan_timestamp_seconds ${lastSuccessfulScan}`,
                    '',
                ].join('\n');
            }).then((rendered) => {
                lastMetrics = rendered;
                lastScanAt = Date.now();

                return rendered;
            }).finally(() => {
                running = undefined;
            });
        }

        return running;
    };

    server.get('/metrics', async (_request, reply) => {
        reply.type('text/plain; version=0.0.4; charset=utf-8');

        const inventory = await inventoryMetrics();
        const storeText = await store.renderMetrics();
        const syncText = await syncMetrics.render();

        return `${inventory}${storeText}${syncText}`;
    });
}
