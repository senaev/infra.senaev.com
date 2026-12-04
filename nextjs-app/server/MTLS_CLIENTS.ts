import { TRAEFIK, VMAGENT } from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';

/** Traefik forwards senaev.com and senaev.ru; vmagent scrapes /api/metrics. */
export const ALLOWED_CALLERS: readonly string[] = [
    TRAEFIK,
    VMAGENT,
];
