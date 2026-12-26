/** The DNS name in the internal mTLS certificate of a service: its name in the cluster DNS. */
export function getMtlsName({ service, namespace }: {
    service: string;
    namespace: string;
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
