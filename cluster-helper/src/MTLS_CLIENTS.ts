import {
    ALERTMANAGER, N8N, OBSIDIAN_SYNC, QBITTORRENT, TRAEFIK, VPN_SUBSCRIPTION,
} from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';

export const ALLOWED_CALLERS: readonly string[] = [
    VPN_SUBSCRIPTION,
    ALERTMANAGER,
    QBITTORRENT,
    N8N,
    // Reports the changes of a daily note with a diary tracking items message.
    OBSIDIAN_SYNC,
    // Forwards the public routes (`createPublicRoutes`).
    TRAEFIK,
];
