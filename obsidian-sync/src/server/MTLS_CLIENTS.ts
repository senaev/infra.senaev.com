import {
    CLUSTER_HELPER, N8N, NEXTJS_APP, TRAEFIK, VMAGENT,
} from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';

/** The vault API: only cluster-helper, which serves the Obsidian MCP endpoint. */
export const ALLOWED_CALLERS: readonly string[] = [CLUSTER_HELPER];

/** `GET /metrics`: only vmagent, which scrapes it. */
export const METRICS_CALLERS: readonly string[] = [VMAGENT];

export const PUBLISHED_FILE_CALLERS: readonly string[] = [NEXTJS_APP];

/** Only n8n triggers the evening diary tracking reminder. */
export const DIARY_TRACKING_REMINDER_CALLERS: readonly string[] = [N8N];

/** The sync with the devices: only Traefik, which forwards their requests from the internet. */
export const SYNC_CALLERS: readonly string[] = [TRAEFIK];

export const ALL_CALLERS: readonly string[] = [
    ...SYNC_CALLERS,
    ...ALLOWED_CALLERS,
    ...METRICS_CALLERS,
    ...PUBLISHED_FILE_CALLERS,
    ...DIARY_TRACKING_REMINDER_CALLERS,
];
