import {
    ALERTMANAGER, N8N, QBITTORRENT, TRAEFIK, VPN_SUBSCRIPTION,
} from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';

export const ALLOWED_CALLERS: readonly string[] = [
    VPN_SUBSCRIPTION,
    ALERTMANAGER,
    QBITTORRENT,
    N8N,
    // Forwards the public routes (`createPublicRoutes`).
    TRAEFIK,
];
