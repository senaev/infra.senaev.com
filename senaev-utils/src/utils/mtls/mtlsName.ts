/** A service with an internal mTLS certificate. The services of a media workspace start with its name. */
type MtlsService =
    | 'alertmanager'
    | 'cluster-helper'
    | 'n8n'
    | 'nextjs-app'
    | 'node-shell'
    | 'obsidian-sync'
    | 'senaev-claude-code'
    | 'senaev-code-tools'
    | 'senaev-codex'
    | 'traefik'
    | 'transcriber'
    | 'vmagent'
    | 'vpn-subscription'
    | `${string}-media-server-helper`
    | `${string}-qbittorrent`;

type MtlsNamespace = 'senaev-com' | 'telemetry' | 'traefik' | 'vpn';

/** The DNS name in the internal mTLS certificate of a service: its name in the cluster DNS. */
export function getMtlsName({ service, namespace }: {
    service: MtlsService;
    namespace: MtlsNamespace;
}): string {
    return `${service}.${namespace}.svc.cluster.local`;
}

/**
 * The origin of an mTLS server, for `createMtlsClient`. Only for a service that accepts mTLS calls:
 * the name of a service that is only a caller, such as Traefik, is not an address.
 */
export function getMtlsUrl(mtlsName: string): string {
    return `https://${mtlsName}:8443`;
}
