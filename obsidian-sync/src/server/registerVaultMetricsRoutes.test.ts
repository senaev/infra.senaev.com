import {
    mkdtemp, rm, writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
    afterEach, expect, it,
} from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';

import { logger } from '../logger';
import { createSyncMetrics } from '../sync-server/syncMetrics';
import { createTestVaultStore } from '../vault-store/createTestVaultStore.test-util';

import { registerVaultMetricsRoutes } from './registerVaultMetricsRoutes';

const servers: FastifyInstance[] = [];
const roots: string[] = [];

afterEach(async () => {
    const serversItems = servers.map((server) => server.close());

    await Promise.all(serversItems);
    const rootsItems = roots.map((root) => rm(root, {
        recursive: true,
        force: true,
    }));

    await Promise.all(rootsItems);
    servers.length = 0;
    roots.length = 0;
});

it('serves the scrape metrics', async () => {
    const tempDir = tmpdir();
    const vaultMetricsRoutePath = join(tempDir, 'vault-metrics-route-');
    const root = await mkdtemp(vaultMetricsRoutePath);

    roots.push(root);
    const filePath = join(root, 'file.csv');

    await writeFile(filePath, 'hello');
    const server = Fastify({
        loggerInstance: logger,
    });

    servers.push(server);
    const store = createTestVaultStore(root);
    const syncMetrics = createSyncMetrics();

    registerVaultMetricsRoutes(server, {
        store,
        syncMetrics,
    });
    syncMetrics.recordDiskCheck('full', []);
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
    expect(metrics.body).toContain('\nobsidian_sync_disk_checks_total{type="full",result="done"} 1\n');
});

it('indicates scan failure instead of serving stale inventory as healthy', async () => {
    const tempDir = tmpdir();
    const root = join(tempDir, 'this-vault-does-not-exist');
    const server = Fastify({
        loggerInstance: logger,
    });

    const store = createTestVaultStore(root);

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
