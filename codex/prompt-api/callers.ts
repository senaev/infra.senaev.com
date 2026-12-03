/**
 * The service that calls the mTLS port of the prompt API, by the DNS name in its client
 * certificate (`provisioning/helm/senaev-com/templates/internal-mtls.yaml`). The chart is deployed
 * to the `senaev-com` namespace.
 */
export const CLUSTER_HELPER = 'cluster-helper.senaev-com.svc.cluster.local';

/** The services that may call `/run` on the mTLS port: see `registerMtlsCallerAllowlist`. */
export const ALLOWED_CALLERS: readonly string[] = [CLUSTER_HELPER];
