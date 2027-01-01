import type { FastifyInstance } from 'fastify';
import { createMtlsScopeForFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsScopeForFastifyServer';

import type { DiaryTrackingItemsMessageWatch } from '../diary-tracking-items/watchDiaryTrackingItemsMessages';
import { createShortLinksStore } from '../short-links/shortLinksStore';
import type { ServerIndex } from '../vault-store/ServerIndex';
import type { SyncMetrics } from '../sync-server/syncMetrics';
import type { VaultStore } from '../vault-store/VaultStore';
import { createVaultToolsConfig } from '../vault-tools/vaultToolsConfig';

import {
    ALLOWED_CALLERS, DAILY_NOTE_CALLERS, DIARY_TRACKING_ITEMS_CALLERS, METRICS_CALLERS, PUBLISHED_FILE_CALLERS,
    SYNC_CALLERS,
} from './MTLS_CLIENTS';
import { registerDailyNoteRoutes } from './registerDailyNoteRoutes';
import { registerDiaryTrackingItemsRoutes } from './registerDiaryTrackingItemsRoutes';
import { registerJobSearchRoutes } from './registerJobSearchRoutes';
import { registerMilestoneRoutes } from './registerMilestoneRoutes';
import { registerPublicFileRoutes } from './registerPublicFileRoutes';
import { registerPublicStaticRoutes } from './registerPublicStaticRoutes';
import { registerShortLinkRoutes } from './registerShortLinkRoutes';
import { registerReminderRoutes } from './registerReminderRoutes';
import { registerSyncRoutes } from './registerSyncRoutes';
import { registerVaultMetricsRoutes } from './registerVaultMetricsRoutes';
import { registerVaultToolRoutes } from './registerVaultToolRoutes';

/**
 * Everything that reads or edits the vault. Only for the scope of `ALLOWED_CALLERS`: see
 * `registerVaultServerRoutes`.
 */
function registerProtectedVaultRoutes(server: Pick<FastifyInstance, 'addHook' | 'get' | 'post' | 'register'>, store: VaultStore): void {
    const mcpFiles = store.createFileManagerForSource('mcp');
    const mcpConfig = createVaultToolsConfig(mcpFiles);
    const reminderFiles = store.createFileManagerForSource('reminders');
    const reminderConfig = createVaultToolsConfig(reminderFiles);
    const jobSearchFiles = store.createFileManagerForSource('job_search');
    const jobSearchConfig = createVaultToolsConfig(jobSearchFiles);
    const shortLinkFiles = store.createFileManagerForSource('short_links');
    const shortLinks = createShortLinksStore(shortLinkFiles);
    const milestoneFiles = store.createFileManagerForSource('milestones');

    registerVaultToolRoutes(server, mcpConfig);
    registerReminderRoutes(server, reminderConfig);
    registerJobSearchRoutes(server, jobSearchConfig);
    registerShortLinkRoutes(server, shortLinks);
    registerMilestoneRoutes(server, milestoneFiles);
    registerPublicStaticRoutes(server);
}

/**
 * All routes of the one mTLS listener. Each group of routes is a Fastify scope with its own
 * allowlist, so a service reaches only its own routes on the shared port: the public-facing
 * nextjs-app reads published notes and files and cannot reach the vault API, vmagent reads
 * only the metrics, and Traefik reaches only the sync, which also checks a token. The server itself must allow `ALL_CALLERS` (`createMtlsFastifyServer`), which
 * also covers the 404 handler.
 */
export async function registerVaultServerRoutes(server: FastifyInstance, {
    store, index, syncMetrics, syncToken, diaryTrackingItemsWatch,
}: {
    store: VaultStore;
    index: ServerIndex;
    syncMetrics: SyncMetrics;
    syncToken: string;
    diaryTrackingItemsWatch: Pick<DiaryTrackingItemsMessageWatch, 'track'>;
}): Promise<void> {
    const diaryFiles = store.createFileManagerForSource('diary');
    const publicFiles = store.createFileManagerForSource('public_files');
    const syncFiles = store.createFileManagerForSource('sync');

    await createMtlsScopeForFastifyServer(server, ALLOWED_CALLERS, (scope) => {
        registerProtectedVaultRoutes(scope, store);
    });
    await createMtlsScopeForFastifyServer(server, METRICS_CALLERS, (scope) => {
        registerVaultMetricsRoutes(scope, {
            store,
            syncMetrics,
        });
    });
    await createMtlsScopeForFastifyServer(server, PUBLISHED_FILE_CALLERS, (scope) => {
        registerPublicFileRoutes(scope, publicFiles);
    });
    await createMtlsScopeForFastifyServer(server, DIARY_TRACKING_ITEMS_CALLERS, (scope) => {
        registerDiaryTrackingItemsRoutes(scope, {
            config: createVaultToolsConfig(diaryFiles),
            watch: diaryTrackingItemsWatch,
        });
    });
    const dailyNoteConfig = createVaultToolsConfig(diaryFiles);

    await createMtlsScopeForFastifyServer(server, DAILY_NOTE_CALLERS, (scope) => {
        registerDailyNoteRoutes(scope, dailyNoteConfig);
    });
    await createMtlsScopeForFastifyServer(server, SYNC_CALLERS, (scope) => {
        registerSyncRoutes(scope, {
            token: syncToken,
            index,
            files: syncFiles,
            metrics: syncMetrics,
        });
    });
}
