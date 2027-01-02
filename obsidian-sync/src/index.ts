import { createShutdownController } from 'senaev-utils/src/utils/process/createShutdownController';

import {
    OBSIDIAN_SYNC_TOKEN, OBSIDIAN_VAULT_PATH, SYNC_INDEX_PATH, TG_TOKEN_DIARY_TRACKING_BOT,
} from './env';
import { startDiaryTrackingPropertiesMigration } from './diary-tracking-items/migrateDiaryTrackingProperties';
import { logger } from './logger';
import { runVaultServer } from './server/runVaultServer';
import { ServerIndex } from './vault-store/ServerIndex';
import { startDiskChecks } from './sync-server/startDiskChecks';
import { createSyncMetrics } from './sync-server/syncMetrics';
import { startTelegramPostSyncInBackground } from './telegram-post-sync/startTelegramPostSync';
import { startFindingLinks } from './vault-store/startFindingLinks';
import { VaultStore } from './vault-store/VaultStore';

const subscribeShutdown = createShutdownController(
    process,
    (error) => logger.error(error, '❌ Obsidian shutdown failed')
);

// Each part is subscribed right after it exists, so on a signal they close in the reverse order:
// the index last, because the other parts use it.
async function main(): Promise<void> {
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
        diaryTrackingBotToken: TG_TOKEN_DIARY_TRACKING_BOT,
    });

    subscribeShutdown(() => server.close());

    const background = startTelegramPostSyncInBackground(store);

    subscribeShutdown(() => background.close());

    const diskChecks = startDiskChecks({
        index,
        store,
        metrics,
    });

    subscribeShutdown(() => diskChecks.close());

    const linksSearch = startFindingLinks(store);

    subscribeShutdown(() => linksSearch.close());

    startDiaryTrackingPropertiesMigration(store);
}

// A failure is an unhandled rejection: Node prints it and exits with 1.
void main();
