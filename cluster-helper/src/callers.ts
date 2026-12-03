/**
 * The services that call cluster-helper over mTLS, each by the DNS name in its client certificate.
 * vpn-subscription runs in the `vpn` namespace
 * (`provisioning/helm/vpn/templates/vpn-subscription-tls.yaml`).
 */
export const VPN_SUBSCRIPTION = 'vpn-subscription.vpn.svc.cluster.local';

/**
 * Alertmanager of the vm-stack release, in the `telemetry` namespace
 * (`provisioning/helm/telemetry/vm-stack/templates/alertmanager-certificate.yaml`).
 */
export const ALERTMANAGER = 'alertmanager.telemetry.svc.cluster.local';

/** qBittorrent on senaev-media, its `tg-notify.sh` (`internal-mtls.yaml` of senaev-com). */
export const QBITTORRENT = 'qbittorrent.senaev-com.svc.cluster.local';

/**
 * Every service that may reach the mTLS server at all: see `registerMtlsCallerAllowlist`. Each
 * group of routes narrows it to its own caller, so one caller cannot call the routes of another.
 */
export const ALLOWED_CALLERS: readonly string[] = [
    VPN_SUBSCRIPTION,
    ALERTMANAGER,
    QBITTORRENT,
];
