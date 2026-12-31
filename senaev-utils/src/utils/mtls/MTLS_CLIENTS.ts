import { getMtlsName } from './mtlsName';

// The DNS names in the client certificates of the mTLS callers, one per Certificate in the
// Helm charts. Each service allows its own callers from this list (its local MTLS_CLIENTS.ts).

export const CLUSTER_HELPER = getMtlsName({
    service: 'cluster-helper',
    namespace: 'senaev-com',
});

export const OBSIDIAN_SYNC = getMtlsName({
    service: 'obsidian-sync',
    namespace: 'senaev-com',
});

export const VPN_SUBSCRIPTION = getMtlsName({
    service: 'vpn-subscription',
    namespace: 'vpn',
});

export const NEXTJS_APP = getMtlsName({
    service: 'nextjs-app',
    namespace: 'senaev-com',
});

export const N8N = getMtlsName({
    service: 'n8n',
    namespace: 'senaev-com',
});

export const ALERTMANAGER = getMtlsName({
    service: 'alertmanager',
    namespace: 'telemetry',
});

export const VMAGENT = getMtlsName({
    service: 'vmagent',
    namespace: 'telemetry',
});

export const TRAEFIK = getMtlsName({
    service: 'traefik',
    namespace: 'traefik',
});
