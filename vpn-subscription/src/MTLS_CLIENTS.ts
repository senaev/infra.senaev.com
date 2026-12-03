/** The client certificate of Traefik, which forwards vpn-subscription.senaev.com. */
export const TRAEFIK = 'traefik.traefik.svc.cluster.local';

export const ALLOWED_CALLERS: readonly string[] = [TRAEFIK];
