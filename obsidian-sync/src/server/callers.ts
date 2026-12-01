/**
 * The services that call obsidian-sync, each by the DNS name in its client certificate
 * issued by internal-ca in each caller’s namespace.
 */
export const CLUSTER_HELPER = 'cluster-helper.senaev-com.svc.cluster.local';

export const VMAGENT = 'vmagent.telemetry.svc.cluster.local';

/**
 * senaev.com (nextjs-app in senaev-com), the only caller of the published-file port 8444. It is
 * public-facing, so it is not in `ALLOWED_CALLERS` and cannot reach the vault API.
 */
export const NEXTJS_APP = 'nextjs-app.senaev-com.svc.cluster.local';

/** The services that may call the protected routes: see `registerMtlsCallerAllowlist`. */
export const ALLOWED_CALLERS: readonly string[] = [
    CLUSTER_HELPER,
    VMAGENT,
];

/** The services that may read published notes and files on port 8444. */
export const PUBLISHED_FILE_CALLERS: readonly string[] = [NEXTJS_APP];
