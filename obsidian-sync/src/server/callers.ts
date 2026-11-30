/**
 * The services that call obsidian-sync, each by the DNS name in its client certificate
 * issued by internal-ca in each caller’s namespace.
 */
export const CLUSTER_HELPER = 'cluster-helper.senaev-com.svc.cluster.local';

export const VMAGENT = 'vmagent.telemetry.svc.cluster.local';

/** The services that may call the protected routes: see `registerMtlsCallerAllowlist`. */
export const ALLOWED_CALLERS: readonly string[] = [
    CLUSTER_HELPER,
    VMAGENT,
];
