// The DNS names in the client certificates of the mTLS callers, one per Certificate in the
// Helm charts. Each service allows its own callers from this list (its local MTLS_CLIENTS.ts).

export const CLUSTER_HELPER = 'cluster-helper.senaev-com.svc.cluster.local';

export const VPN_SUBSCRIPTION = 'vpn-subscription.vpn.svc.cluster.local';

export const NEXTJS_APP = 'nextjs-app.senaev-com.svc.cluster.local';

export const QBITTORRENT = 'qbittorrent.senaev-com.svc.cluster.local';

export const N8N = 'n8n.senaev-com.svc.cluster.local';

export const ALERTMANAGER = 'alertmanager.telemetry.svc.cluster.local';

export const VMAGENT = 'vmagent.telemetry.svc.cluster.local';

/** Traefik (Certificate `traefik-tls` in the traefik chart), which forwards the public routes. */
export const TRAEFIK = 'traefik.traefik.svc.cluster.local';
