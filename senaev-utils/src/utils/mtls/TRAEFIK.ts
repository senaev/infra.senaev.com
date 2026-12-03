/**
 * The DNS name in the client certificate of Traefik (Certificate `traefik-tls` in the traefik
 * chart). The services whose public routes Traefik forwards over mTLS allow it.
 */
export const TRAEFIK = 'traefik.traefik.svc.cluster.local';
