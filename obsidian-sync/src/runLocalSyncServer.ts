import { resolve } from 'node:path';

import Fastify from 'fastify';

import { registerSyncRoutes } from './server/registerSyncRoutes';
import { ServerIndex } from './sync-server/ServerIndex';
import { startDiskChecks } from './sync-server/startDiskChecks';
import { createSyncMetrics } from './sync-server/syncMetrics';
import { VaultStore } from './vault-store/VaultStore';

const PORT = 8090;

/**
 * The sync server alone, for a test vault: `npm run sync:local -- <existing folder>`. It has no access protection, so it
 * listens only on this computer.
 */
async function main(): Promise<void> {
    const folder = process.argv[2];

    if (folder === undefined) {
        throw new Error('Usage: npm run sync:local -- <existing folder for the files of the server>');
    }

    const root = resolve(folder);

    const index = new ServerIndex(`${root}.index.sqlite`);
    const metrics = createSyncMetrics();
    const files = new VaultStore({
        root,
        index,
    }).createFileManagerForSource('sync');

    await startDiskChecks({
        index,
        files,
        metrics,
    }).firstCheck;

    const server = Fastify();

    registerSyncRoutes(server, {
        index,
        files,
        metrics,
    });

    const address = await server.listen({
        port: PORT,
        host: '127.0.0.1',
    });

    // eslint-disable-next-line no-console
    console.log(`✅ The sync server for ${root} is at ${address}`);
}

void main();
