export const CLUSTER_HELPER = 'cluster-helper.senaev-com.svc.cluster.local';

export const VMAGENT = 'vmagent.telemetry.svc.cluster.local';

export const NEXTJS_APP = 'nextjs-app.senaev-com.svc.cluster.local';

export const ALLOWED_CALLERS: readonly string[] = [
    CLUSTER_HELPER,
    VMAGENT,
];

export const PUBLISHED_FILE_CALLERS: readonly string[] = [NEXTJS_APP];

export const ALL_CALLERS: readonly string[] = [
    ...ALLOWED_CALLERS,
    ...PUBLISHED_FILE_CALLERS,
];
