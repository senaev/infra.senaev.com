import {
    CLUSTER_HELPER, NEXTJS_APP, VMAGENT,
} from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';

export const ALLOWED_CALLERS: readonly string[] = [
    CLUSTER_HELPER,
    VMAGENT,
];

export const PUBLISHED_FILE_CALLERS: readonly string[] = [NEXTJS_APP];

/** The diary scores routes: only cluster-helper, which sends the evening diary scores message. */
export const DIARY_SCORES_CALLERS: readonly string[] = [CLUSTER_HELPER];

export const ALL_CALLERS: readonly string[] = [
    ...ALLOWED_CALLERS,
    ...PUBLISHED_FILE_CALLERS,
];
