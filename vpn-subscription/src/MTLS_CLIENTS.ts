import { TRAEFIK } from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';

/** Traefik forwards vpn-subscription.senaev.com. */
export const ALLOWED_CALLERS: readonly string[] = [TRAEFIK];
