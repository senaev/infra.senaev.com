export const VPN_SUBSCRIPTION = 'vpn-subscription.vpn.svc.cluster.local';

export const ALERTMANAGER = 'alertmanager.telemetry.svc.cluster.local';

export const QBITTORRENT = 'qbittorrent.senaev-com.svc.cluster.local';

export const N8N = 'n8n.senaev-com.svc.cluster.local';

/** The client certificate of Traefik, which forwards the public routes (`createPublicRoutes`). */
export const TRAEFIK = 'traefik.traefik.svc.cluster.local';

export const ALLOWED_CALLERS: readonly string[] = [
    VPN_SUBSCRIPTION,
    ALERTMANAGER,
    QBITTORRENT,
    N8N,
    TRAEFIK,
];
