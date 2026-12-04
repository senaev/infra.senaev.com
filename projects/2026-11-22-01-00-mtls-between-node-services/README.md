# 2026-11-22 — mTLS between the Node.js services

- [x] Every call between the self-written Node.js containers of this repo is mutual TLS with a certificate from the private CA, and the shared tokens between them are gone.

## Goal

The first project ([inter-service certificate authentication](../2026-11-15-11-00-inter-service-certificate-authentication/README.md))
did cluster-helper → obsidian-sync. Do the same for the other edges between our Node.js containers:
the callee knows its callers by the DNS name in their certificate, the caller checks the name of the
callee, and nothing falls back to plain HTTP or to a token.

## Context

Foundation already in the repo: `senaev-utils/src/utils/mtls` (`watchTlsCredentials`,
`createMtlsFastifyServer`, `createMtlsClient` for one origin, `registerMtlsAuthentication`),
`cluster-helper/src/run.ts` (one shared watcher, `createShutdownController`),
`registerMtlsCallerAllowlist` (now only in obsidian-sync), leaf Certificates in
`provisioning/helm/senaev-com/templates/internal-mtls.yaml`, and the CA `internal-ca` in the `pki` namespace.

Edges in scope (from the inventory of 2026-11-22):

| Edge | Today | Where |
|---|---|---|
| cluster-helper → code-tools, `:8080` | Bearer token `INTERNAL_TOKEN_BETWEEN_CLUSTER_HELPER_AND_CODE_TOOLS`; `/health` skips the token for the kubelet | client `cluster-helper/src/chatGptMcp/callToolServer.ts`, `codeToolsApi.ts`; server `code-tools/src/server/createCodeToolsServer.ts`; Service and NetworkPolicy in `llm-workspace/_code-tools.tpl`. code-tools runs on senaev-madrid |
| cluster-helper → media-server-helper, `:3000` `POST /torrent-files` | None: no token, no NetworkPolicy, no probes | client `cluster-helper/src/torrentOutbox.ts:89`; server `media-server-helper/src/torrentFileReceiver.ts`. It runs on **senaev-media** (home node) |
| vpn-subscription → cluster-helper, `:80` `POST /telegram/send-message` | None; NetworkPolicy only; reached through the ExternalName Service `cluster-helper` in the `vpn` namespace | client `vpn-subscription/src/index.ts:234`; cluster-helper's 8443 listener has no routes yet |

Out of scope: callers that cannot present our certificate and stay on plain HTTP — n8n, Alertmanager,
qbittorrent's `curl` and the kubelet probes on cluster-helper `:80`; vmagent scrapes (`/metrics` of
obsidian-sync stays on 8080); Traefik (it ends TLS with Let's Encrypt); Python services; third-party
containers. Also out of scope, for a later change: nextjs-app → obsidian-sync on `:8080` (`?note=`,
`?file=`, no authentication today). Its client is in another repo (senaev.com, image
`ghcr.io/senaev/senaev.com`, `NOTES_REMOTE_URL` in `nextjs-app.yaml:33`), so one pull request here cannot
change both sides.

Update of 2026-12-03: some of these callers moved to mTLS later. Alertmanager and qBittorrent call
cluster-helper on `8443` ([#372](https://github.com/senaev/infra.senaev.com/pull/372), 471e6ead). vmagent
and nextjs-app call obsidian-sync on `8443`, and its plain `8080` is closed
([#375](https://github.com/senaev/infra.senaev.com/pull/375)). Still plain HTTP: n8n → cluster-helper `:80`
(no authentication, NetworkPolicy only), the kubelet probes, Traefik → the services, cluster-helper →
mcp-grafana `:8000`, and n8n → the prompt API.

Update of 2026-12-04: n8n → cluster-helper ([#398](https://github.com/senaev/infra.senaev.com/pull/398))
and Traefik → cluster-helper, vpn-subscription and nextjs-app
([#400](https://github.com/senaev/infra.senaev.com/pull/400),
[#406](https://github.com/senaev/infra.senaev.com/pull/406)) use mTLS too. Still plain HTTP: the kubelet
probes (on a separate health port, closed to other pods), cluster-helper → mcp-grafana `:8000`
(a third-party server), and n8n → the prompt API of Claude Code and Codex.

Update of 2026-12-04, later: n8n no longer calls the prompt API. It starts the job search round on
cluster-helper, which calls the prompt API of Claude Code and Codex over mTLS on `8443`, the only
allowed caller ([#409](https://github.com/senaev/infra.senaev.com/pull/409)). Still plain HTTP: the
kubelet probes and cluster-helper → mcp-grafana `:8000` → Grafana (third-party servers that cannot
require a client certificate; see Result).

## Plan

One pull request for the three edges (decided by the user). Order inside it:

1. **senaev-utils.** Move `registerMtlsCallerAllowlist` from obsidian-sync to `utils/mtls`; each service
   keeps its own `callers.ts`. cluster-helper creates one `createMtlsClient` for each callee from the
   one shared watcher.
2. **Certificates** (7 days, renewed 3 days before the end, the same settings as now):
   `media-server-helper-tls` in `internal-mtls.yaml`, `<workspace>-code-tools-tls` in
   `llm-workspace/_code-tools.tpl` (its name follows the workspace, so it is `senaev-code-tools-tls`;
   server certificates), and `vpn-subscription-tls` in the `vpn` release (client; a Secret is
   namespaced). Names are `<service>.<namespace>.svc.cluster.local`; the code-tools name is the name
   of its Service, `senaev-code-tools.senaev-com.svc.cluster.local`.
3. **code-tools.** mTLS server for all tool routes; remove the bearer token (Vault property, env
   in cluster-helper and code-tools, `external-secret.yaml`). Allowed caller: cluster-helper. The kubelet
   cannot present a certificate, so a second Fastify instance on a plain port serves only `/health` (the
   same pattern as obsidian-sync), and the probe moves to that port.
4. **media-server-helper.** mTLS server for `/torrent-files` on 8443; plain port 3000 is closed (one caller,
   no probes); allowed caller: cluster-helper; add an ingress NetworkPolicy. The outbox of cluster-helper
   keeps the files while the service restarts. The log of an invalid request no longer holds the whole
   body (`AGENTS.md` forbids it), only the body type.
5. **vpn-subscription → cluster-helper.** First route on cluster-helper's 8443: `POST /telegram/send-message`
   (the same handler as on port 80, shared function), behind the caller allowlist (only
   `vpn-subscription.vpn.svc.cluster.local`) and a NetworkPolicy rule for port 8443. vpn-subscription
   dials `cluster-helper.senaev-com.svc.cluster.local:8443` directly. The ExternalName Service `cluster-helper`
   in the `vpn` namespace (`provisioning/helm/vpn/templates/cluster-helper.yaml`, a DNS alias to the real
   name that only vpn-subscription used) is deleted, because the host in the URL must match the DNS name
   in the certificate.
6. **Tests, docs, cleanup.** Tests for each new client and server; update `AGENTS.md` (the internal mTLS
   section, the tokens), the README of this project and the worklog; delete the code-tools token in Vault.

## Verification

- Each edge works end-to-end: a code tool call from ChatGPT, a torrent file delivered to senaev-media, a
  vpn-subscription Telegram message.
- A request without a certificate, with a certificate of another CA, or from another service of the same CA
  fails on every new mTLS port (tests, and one live check with `curl` from a pod).
- No token or plain port is left for these edges: the Vault property for code-tools is deleted, and
  `grep` finds no use of it.
- `kubectl get certificate -A` shows every new Certificate ready; `npm run test:smoke` passes; no errors in
  Datadog logs after the deploy.

## Result

Done and verified on the live cluster on 2026-11-22 (pull request
[#272](https://github.com/senaev/infra.senaev.com/pull/272), merged and deployed). Ports: code-tools tool
routes on 8443 and `/health` on plain 8081 (the Service has only 8443); media-server-helper on 8443 only;
cluster-helper `:8443` has `POST /telegram/send-message`, open in the NetworkPolicy only to
vpn-subscription. cluster-helper `:80` lost the vpn-subscription rule. The Vault properties
`INTERNAL_TOKEN_BETWEEN_CLUSTER_HELPER_AND_CODE_TOOLS` and `INTERNAL_TOKEN_BETWEEN_CLUSTER_HELPER_AND_OBSIDIAN`
are deleted.

The review before the merge found one defect, fixed in the same pull request: the mTLS server of code-tools
had lost the 4 MiB body limit (`code-write` can send about 2 MB of JSON), so Fastify's 1 MiB default would
have answered 413. `createCodeToolsMtlsServer` sets it now, and a test sends a 2 MiB body. The tests
"refuses a caller without a certificate" now use `fetchWithoutClientCertificate` (`testPki.ts`), which trusts
the test CA: global `fetch` failed on the server certificate first and proved nothing.

Alerts on the certificates are added in the follow-up pull request
([#275](https://github.com/senaev/infra.senaev.com/pull/275)), because a leaf lasts 7 days and renews at day 4,
so a broken renewal would show in the services only after days: a `VMServiceScrape` of cert-manager (in the
`vm-stack` chart) and the rules `certificate-not-ready` (15 min), `certificate-expires-soon` (under 2 days) and
`certificate-metrics-unavailable`. Check after its deploy: the `cert-manager` target is up in vmagent and
`certmanager_certificate_ready_status` has a series for each of the six Certificates.

✅ nextjs-app and vmagent to mTLS, plain `:8080` of obsidian-sync closed: done in
[mTLS for nextjs-app and vmagent](../2026-11-22-17-18-mtls-nextjs-app-and-vmagent/README.md) (#375).

✅ n8n and Traefik to mTLS (2026-12-04): see "Follow-ups" below. Every call to our own Node.js
services now needs a client certificate of the private CA; only the kubelet probes reach a plain
health port. The prompt API of Claude Code and Codex is mTLS too, called by cluster-helper only
([#409](https://github.com/senaev/infra.senaev.com/pull/409)).

Open for later: cluster-helper → mcp-grafana → Grafana. Both can serve HTTPS with a server certificate,
but neither can require a client certificate (mcp-grafana checks callers only by a bearer token). So
either HTTPS only (encryption and server identity, callers still limited by the NetworkPolicy), or a
small mTLS proxy sidecar in front of each server for a real caller check.

### Who can read the CA key (2026-12-03)

The CA key is the Secret `pki/internal-ca`. Anyone who reads it can issue a certificate for any
service name, so every mTLS check above depends on it. An RBAC audit (`kubectl auth can-i` for every
ServiceAccount, run by the owner) found six monitoring and ingress accounts that could read Secrets in
every namespace. All six are narrowed now:

| PR | Change |
|---|---|
| [#389](https://github.com/senaev/infra.senaev.com/pull/389) (3b701752) | vm-operator in single-namespace mode (`watchNamespaces: [telemetry]`, all its rules in a Role there); our own vmagent ServiceAccount (`vm-stack/templates/vmagent-rbac.yaml`: discovery cluster-wide, ConfigMaps and Secrets only in `telemetry`); Grafana `rbac.namespaced: true`; kube-state-metrics without the `secrets` collector; the four scrape objects outside `telemetry` moved there with `namespaceSelector.matchNames`. Traefik got Secrets only in the namespaces with routes (an interim step) |
| [#391](https://github.com/senaev/infra.senaev.com/pull/391) (3808f894) | Datadog `kubeStateMetricsCore.collectSecretMetrics: false`: the Cluster Agent could list every Secret. No monitor used `kubernetes_state.secret.*` |
| [#390](https://github.com/senaev/infra.senaev.com/pull/390) (3ea1f5b5) | Every public route moved into the traefik chart (`ingressRoutes`, `ingressRouteTCPs`, `middlewares`, `basicAuth`). Each backend is an ExternalName Service in `traefik`. Traefik runs only the CRD provider, watches only `traefik`, and has one Role there |
| [#392](https://github.com/senaev/infra.senaev.com/pull/392) (b6b6ade4) | The old Ingresses, Middlewares and basic-auth Secrets in the app charts removed. Grafana's domain is set in `grafana.ini`, because the chart used to take it from the Ingress |

Traefik needs Secret access in every namespace it watches: its providers start a Secrets informer
there and wait for it to sync, and they look up Services only in watched namespaces. `resourceNames`
does not limit list/watch. So the only way to keep Traefik out of the app namespaces was to have all
routes in `traefik`, pointing at ExternalName Services. The cost: Traefik no longer balances between
pods or skips unready ones (no backend has more than one replica), and a new route goes into
`provisioning/helm/traefik/values.yaml`, not the app chart. The unmanic routes and
`test.senaev.com/test-elasticsearch` were dropped (both apps are disabled).

One-time cleanup after #389, run by the owner: the old vmagent ClusterRole and ClusterRoleBinding
`monitoring:telemetry:vmagent-vm-stack-victoria-metrics-k8s-stack`. In single-namespace mode the
operator no longer manages them, so it never removes its finalizer, and the delete hung until the
finalizer was patched away:

```bash
k3s kubectl delete clusterrolebinding,clusterrole monitoring:telemetry:vmagent-vm-stack-victoria-metrics-k8s-stack
k3s kubectl patch clusterrolebinding monitoring:telemetry:vmagent-vm-stack-victoria-metrics-k8s-stack --type=merge -p '{"metadata":{"finalizers":null}}'
k3s kubectl patch clusterrole monitoring:telemetry:vmagent-vm-stack-victoria-metrics-k8s-stack --type=merge -p '{"metadata":{"finalizers":null}}'
```

Verified after the deploys: every public host answers with the same code as before, the smoke tests
pass, all 55 scrape targets are up, and the VPN probes are unchanged. `auth can-i list secrets` for
Traefik is `yes` only in `traefik`, and `no` for the Datadog Cluster Agent in `pki`.

Accounts that can still read Secrets in `pki`, all accepted:

- kube-system `generic-garbage-collector`, `namespace-controller`, `resourcequota-controller` (list
  only): built-in controllers.
- `pki/cert-manager`, `pki/cert-manager-cainjector`: they issue and inject the certificates.
- `vault/external-secrets`, `vault/external-secrets-cert-controller`: they write the Secrets from Vault.
- `vault/vault-reloader`: removed. One reloader per namespace with reload annotations replaces it
  (`senaev-com`, `vpn` and `telemetry`, a subchart of their charts with `watchGlobally: false`), each
  with a Role in its own namespace only. Datadog has no reloader: after an API key change, run
  `k3s kubectl -n datadog rollout restart deploy/datadog-cluster-agent ds/datadog`.

A second, one-time audit read every Role, ClusterRole and binding and listed who can read Secrets
directly or indirectly: create Pods or exec into them, create or patch workloads and Jobs, create
ServiceAccount tokens, impersonate, or change RBAC. One more finding: the Datadog Cluster Agent could
patch every Deployment, including those in `pki`, so it could add the CA key Secret to a pod and have
the pod print it into the logs it collects. The rule comes from the chart's language detection, which
only adds annotations and is not used for injection. This PR sets
`datadog.apm.instrumentation.language_detection.enabled: false`, which removes the rule.

Everything else the audit found is expected:

- Cluster-wide: `system:masters`, the kube-system controllers, `local-path-provisioner` (creates
  helper pods for volumes), cert-manager (its `pods:create` is for ACME challenge pods; it reads every
  Secret anyway), external-secrets (`serviceaccounts/token` for its Vault login).
- One namespace only: Datadog in `datadog`, Traefik in `traefik`, Grafana, vmagent and Alertmanager in
  `telemetry`, and the cert-manager webhook's own named Secret in `pki`. vm-operator has pods, RBAC,
  impersonate and Secrets, but in a Role in `telemetry`, so nothing outside it. The reloaders in
  `senaev-com`, `vpn` and `telemetry` (`jobs:create` and workload patches are how they restart pods).

### mTLS helpers (2026-12-03)

[#393](https://github.com/senaev/infra.senaev.com/pull/393) (98945bcf) moved the caller allowlist into
senaev-utils. `createMtlsFastifyServer` takes a required `allowedCallers` list, and
`createMtlsScopeForFastifyServer(server, callers, registerRoutes)` creates a route group with its own
list. The caller lists of every service are unchanged. Each service's list file is now
`MTLS_CLIENTS.ts`.

The routes go in the `registerRoutes` callback, not on a returned scope. A version that returned the
scope was tested against Fastify 5.12: routes added to the scope after the helper resolved did not get
the scope's allowlist, and a caller that was not allowed got 200 instead of 403. AGENTS.md has the rule.

### Follow-ups (2026-12-04)

All done and verified on the live cluster on 2026-12-04 (worklog record of 13:45 UTC):

- [x] Trim the kube-state-metrics collectors to the metric families the chart's alert rules and
  dashboards use (10 collectors dropped). `configmaps` stays: the "Kubernetes Resource Count" panels use it.
- [x] vault-reloader is replaced by one reloader per namespace (see above).
- [x] n8n → cluster-helper uses mTLS on `8443` ([#398](https://github.com/senaev/infra.senaev.com/pull/398)).
  A sidecar pushes the renewed `n8n-tls` into n8n without a restart (credential overwrite endpoint).
- [x] Traefik → cluster-helper and vpn-subscription uses mTLS on `8443`
  ([#400](https://github.com/senaev/infra.senaev.com/pull/400)): their public routes are in a TRAEFIK
  scope (`traefik.traefik.svc.cluster.local`, Certificate `traefik-tls`), each route has `mtls: true`
  and a ServersTransport, and port 3000 is gone. cluster-helper keeps port 80 only for the probes.
- [x] Traefik → nextjs-app uses mTLS on `8443` ([#406](https://github.com/senaev/infra.senaev.com/pull/406)):
  a custom server (`nextjs-app/server/`) runs Next's request handler behind Fastify. TRAEFIK gets the
  site, VMAGENT only `/api/metrics` (no longer public); a plain port 8080 serves only `/api/health` to
  the probes. Port 3000 is gone.

#400 and #406 each switched in one deploy, with a short outage of their hosts accepted by the owner.

Open points:

- [ ] Check the first renewal of `n8n-tls` (about 2026-12-08): the sidecar logs the new certificate,
  and the next n8n call to cluster-helper still passes.

## Risks

- senaev-media (media-server-helper) and senaev-madrid (code-tools) are sensitive nodes. This change touches
  no network setting on them, only the pods. A pod that waits for a missing Secret does not affect the node.
- The tools of code-tools give a shell in its container, so the shell can read the mounted private key of
  the code-tools server (before, it could read the token in the environment). Accepted: the client
  certificate of cluster-helper is not in that container.
- One PR and one deploy: if a service does not start, `git revert` returns the old tokens and ports. The
  tokens must stay in Vault until the deploy is verified.
