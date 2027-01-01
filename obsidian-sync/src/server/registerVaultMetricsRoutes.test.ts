import {
    afterEach, expect, it,
} from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';

import { logger } from '../logger';
import { ServerIndex } from '../vault-store/ServerIndex';
import { createSyncMetrics } from '../sync-server/syncMetrics';
import { VaultStore } from '../vault-store/VaultStore';
import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';

import { registerVaultMetricsRoutes } from './registerVaultMetricsRoutes';

const servers: FastifyInstance[] = [];
const vaults: TestVault[] = [];

afterEach(async () => {
    const serversItems = servers.map((server) => server.close());

    await Promise.all(serversItems);
    const vaultsItems = vaults.map((vault) => vault.remove());

    await Promise.all(vaultsItems);
    servers.length = 0;
    vaults.length = 0;
});

it('serves the scrape metrics', async () => {
    const vault = await createTestVault({ 'file.csv': 'hello' });
    const { store } = vault;

    vaults.push(vault);
    const server = Fastify({
        loggerInstance: logger,
    });

    servers.push(server);
    const syncMetrics = createSyncMetrics();

    registerVaultMetricsRoutes(server, {
        store,
        syncMetrics,
    });
    syncMetrics.recordDiskCheck([]);
    await store.createFileManagerForSource('mcp').read({
        path: 'file.csv',
        maxBytes: MAX_FILE_BYTES,
        execution: createCommandExecution(),
    });

    const metrics = await server.inject({
        method: 'GET',
        url: '/metrics',
    });

    expect(metrics.statusCode).toBe(200);
    expect(metrics.headers['content-type']).toMatch(/^text\/plain; version=0\.0\.4/u);
    expect(metrics.body).toContain('obsidian_vault_files_total 1');
    expect(metrics.body).toContain('obsidian_vault_scan_success 1');
    expect(metrics.body).toContain('\nobsidian_vault_store_reads_total{source="mcp",from="disk"} 1\n');
    expect(metrics.body).toContain('\nobsidian_sync_disk_checks_total{result="done"} 1\n');
});

it('indicates scan failure instead of serving stale inventory as healthy', async () => {
    const server = Fastify({
        loggerInstance: logger,
    });
    const index = new ServerIndex(':memory:');
    const store = new VaultStore({
        root: '/vault',
        index,
    });

    index.close();
    servers.push(server);
    registerVaultMetricsRoutes(server, {
        store,
        syncMetrics: createSyncMetrics(),
    });
    const metrics = await server.inject({
        method: 'GET',
        url: '/metrics',
    });

    expect(metrics.statusCode).toBe(200);
    expect(metrics.body).toContain('obsidian_vault_scan_success 0');
    expect(metrics.body).not.toContain('obsidian_vault_files_total');
});
