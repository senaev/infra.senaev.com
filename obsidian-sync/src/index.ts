import { createShutdownController } from 'senaev-utils/src/utils/process/createShutdownController';

import {
    OBSIDIAN_SYNC_TOKEN, OBSIDIAN_VAULT_PATH, SYNC_INDEX_PATH,
} from './env';
import { logger } from './logger';
import { createVaultSync } from './obsidian-cli/createVaultSync';
import { runVaultServer } from './server/runVaultServer';
import { ServerIndex } from './sync-server/ServerIndex';
import { startDiskChecks } from './sync-server/startDiskChecks';
import { createSyncMetrics } from './sync-server/syncMetrics';
import { startTelegramPostSyncInBackground } from './telegram-post-sync/startTelegramPostSync';
import { VaultStore } from './vault-store/VaultStore';

const subscribeShutdown = createShutdownController(
    process,
    (error) => logger.error(error, '❌ Obsidian shutdown failed')
);

// Each part is subscribed right after it exists, so on a signal they close in the reverse order:
// the background sync and the server first, then the `ob` commands.
async function main(): Promise<void> {
    const sync = createVaultSync();

    subscribeShutdown(() => sync.close());

    await sync.setUp();

    const index = new ServerIndex(SYNC_INDEX_PATH);

    subscribeShutdown(() => index.close());

    // One store for the whole process: it is the only code that reads and writes the vault.
    const store = new VaultStore({
        root: OBSIDIAN_VAULT_PATH,
        index,
    });
    const metrics = createSyncMetrics();
    const server = await runVaultServer({
        store,
        index,
        syncMetrics: metrics,
        syncToken: OBSIDIAN_SYNC_TOKEN,
    });

    subscribeShutdown(() => server.close());

    const background = startTelegramPostSyncInBackground(store);

    subscribeShutdown(() => background.close());

    const files = store.createFileManagerForSource('sync');
    const diskChecks = startDiskChecks({
        index,
        files,
        metrics,
    });

    subscribeShutdown(() => diskChecks.close());

    // Before `ob` changes files: the full check takes a missing file as lost, and `ob` can delete files.
    await diskChecks.firstCheck;
    await sync.runContinuous();
}

// A failure is an unhandled rejection: Node prints it and exits with 1.
void main();
