import {
    ALERTMANAGER, N8N, OBSIDIAN_SYNC, TRAEFIK, VPN_SUBSCRIPTION,
} from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';

import { MEDIA_WORKSPACES } from './env';

/** The qBittorrent of each media workspace. */
export const QBITTORRENT_CALLERS: readonly string[] = MEDIA_WORKSPACES.map(({ qbittorrentMtlsName }) => qbittorrentMtlsName);

export const ALLOWED_CALLERS: readonly string[] = [
    VPN_SUBSCRIPTION,
    ALERTMANAGER,
    ...QBITTORRENT_CALLERS,
    N8N,
    // Reports the changes of a daily note with a diary tracking items message.
    OBSIDIAN_SYNC,
    // Forwards the public routes (`createPublicRoutes`).
    TRAEFIK,
];
