import {
    CLUSTER_HELPER, NEXTJS_APP, VMAGENT,
} from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';

/** The vault API: only cluster-helper, which serves the Obsidian MCP endpoint. */
export const ALLOWED_CALLERS: readonly string[] = [CLUSTER_HELPER];

/** `GET /metrics`: only vmagent, which scrapes it. */
export const METRICS_CALLERS: readonly string[] = [VMAGENT];

export const PUBLISHED_FILE_CALLERS: readonly string[] = [NEXTJS_APP];

/** The diary tracking items routes: only cluster-helper, which sends the evening diary tracking items message. */
export const DIARY_TRACKING_ITEMS_CALLERS: readonly string[] = [CLUSTER_HELPER];

/** The daily note routes: only cluster-helper, which creates the note of the day before the evening message. */
export const DAILY_NOTE_CALLERS: readonly string[] = [CLUSTER_HELPER];

export const ALL_CALLERS: readonly string[] = [
    ...ALLOWED_CALLERS,
    ...METRICS_CALLERS,
    ...PUBLISHED_FILE_CALLERS,
    ...DIARY_TRACKING_ITEMS_CALLERS,
    ...DAILY_NOTE_CALLERS,
];
