## 2026-12-04 16:48 UTC — Prompt API over mTLS came with #409; mcp-grafana left open

#409 moved the job search round into cluster-helper: n8n only starts it, and cluster-helper calls the
prompt API of Claude Code and Codex over mTLS on `8443` (cluster-helper the only allowed caller,
`/health` on 8081). #411 (the same for n8n as the caller) was closed unmerged as superseded.
Left open: cluster-helper → mcp-grafana → Grafana. Both third-party servers can serve HTTPS but cannot
require a client certificate, so the options are HTTPS only or an mTLS proxy sidecar; not decided.

## 2026-12-04 13:45 UTC — Traefik backends over mTLS verified live (#400, #406)

Both deploys succeeded. Checked by the owner: the Traefik client certificate is ready, and the MCP
connectors (cluster-helper over mTLS) work:

```
k3s kubectl -n traefik get certificate traefik-tls
NAME          READY   SECRET        AGE
traefik-tls   True    traefik-tls   56m
```

Checked from outside and in the monitoring: `npm run test:smoke` 5/5; senaev.com, senaev.ru (firstvds
Traefik) and `/socials` answer 200, `/api/metrics` answers 403 on both domains. nextjs-app logs
`✅ nextjs-app listening` and no `Rejected a request`; no TLS errors in the Traefik logs. vmagent scrapes
the new pod over HTTPS: `up{job="nextjs-app", endpoint="https"} = 1`, and `nextjs_http_requests_total`
keeps counting. Every own Node.js backend behind Traefik is now mTLS only.

## 2026-12-04 13:05 UTC — Traefik → nextjs-app over mTLS, with a custom server

`next start` cannot ask for a client certificate, so the container now runs `server/main.ts`,
bundled with esbuild next to the standalone `server.js`. It prepares Next the way `server.js` does
(the config from `.next/required-server-files.json`, `customServer: true`) and hands every request
to `app.getRequestHandler()` from two Fastify listeners:

- 8443, mTLS: TRAEFIK gets the whole site, VMAGENT only `GET /api/metrics`. `/api/metrics` is no
  longer public through Traefik. Fastify parses no body: Next reads it from the raw request.
- 8080, plain: only `GET /api/health`, for the probes. The new NetworkPolicy lets only Traefik and
  vmagent in, on 8443.

`nextjs-app-tls` gets `server auth`. Both xray-fallback routes (senaev.com on hetzner, senaev.ru on
firstvds) go to 8443 with `mtls: true`; switched in one deploy, a short outage accepted by the owner.
Checked locally on the built bundle with test certificates: Traefik 200 on `/` and `/socials`, 403 on
`/api/metrics`; vmagent 200 on `/api/metrics`, 403 on `/`; another service 403; no or foreign
certificate refused in the handshake; the health port 200 on `/api/health`, 404 elsewhere.

## 2026-12-04 13:00 UTC — cluster-helper port 80 stays, only for the kubelet

Port 80 serves only `/health` and `/health/ready` for the probes: the kubelet cannot present a
client certificate (no probe type supports one), so the probes cannot use 8443. The NetworkPolicy
allows other pods only on 8443. Checked by the owner: from a pod in senaev-com the port is refused,
from the hetzner node it answers, so the refusal is the policy (kube-router rejects, not drops):

```
pod np-check:  wget: can't connect to remote host (10.42.0.223): Connection refused
hetzner host:  curl http://10.42.0.223/health -> {"status":"ok"}
```

The node itself and `hostNetwork` pods on hetzner can still reach it; the routes return no data.

## 2026-12-04 12:10 UTC — Traefik → cluster-helper and vpn-subscription switched in one step

The owner accepted a short outage, so the PR no longer keeps port 3000 for the switch-over: the
routes of cluster-helper (api, webhook-endpoint, auth, mcp, s, static) and vpn-subscription go to
8443 with `mtls: true`, and the plain listeners, `createPublicServer`, container and Service ports
3000 and the NetworkPolicy rule on 3000 are removed. Until both the new Traefik routes and the new
images are up, these hosts answer 5xx. All mTLS caller names moved to senaev-utils
`utils/mtls/MTLS_CLIENTS.ts`; each service keeps only its allowlist.

## 2026-12-04 10:15 UTC — overwrite endpoint on a random path; Traefik rule removed

The owner wanted the endpoint protected in the pod, not by Traefik. n8n serves it on the public
port 5678 and has no setting to bind it elsewhere, so its path is now random too:
`CREDENTIALS_OVERWRITE_ENDPOINT_FILE` and `..._AUTH_TOKEN_FILE` each read 64 random hex characters
that the init container writes for each pod. The Traefik route, `deny-all` and `pathRegexp` are gone.
The token stays: without it n8n accepts one push per start ("Preset credentials can be set once").
n8n's 404 page repeats the path, so the sidecar logs only the status of a failed push.

```
old fixed path:                      404
random path, no token:               401
random path, uppercase, no token:    401
after v2 push:                       {"cn":"n8n-v2"}
after v1 push (second, no restart):  {"cn":"n8n-v1"}
path in n8n log:                     0
```

## 2026-12-04 10:00 UTC — n8n pinned to 2.49.9

`CREDENTIALS_OVERWRITE_ENDPOINT_AUTH_TOKEN` is in the n8n source but not in its docs, and the image
was `:latest`, which moved to 3.4.4 on 2026-12-04. Without the token, n8n accepts one push per start
and refuses the renewal ("Preset credentials can be set once"). So the image in `n8n.yaml` (hard-coded
there, both containers) is now the version the cluster runs; its source has the same token check, persistence and empty-field fill as 2.50.6:

```
$ n8n --version
2.49.9
imageID docker.n8n.io/n8nio/n8n@sha256:ad0b4e4601b7bdc1bcf21aa19532001536e6db37410854a5bd8558351f08eeea
Docker Hub n8nio/n8n:2.49.9 sha256:ad0b4e4601b7bdc1bcf21aa19532001536e6db37410854a5bd8558351f08eeea
```

The owner removed the n8n paragraph from AGENTS.md.

## 2026-12-03 22:00 UTC — n8n gets a renewed client certificate without a restart

The owner did not want n8n restarted on each renewal. n8n has no file-based client certificate: the
"SSL Certificates" credential takes PEM text, `<VAR>_FILE` settings are read only at startup,
credential expressions see only `$env`, `$vars` and `$secrets` (External Secrets is Enterprise), and
the community node with file paths (`n8n-nodes-https`) has it in a "Pro" tier. A Code node with the
`fs` built-in would let every Code node read the n8n db and config. So the owner chose n8n's
credential overwrite endpoint:

- `CREDENTIALS_OVERWRITE_ENDPOINT=credentials-overwrite`, with a bearer token made by an init
  container for each pod in a memory `emptyDir` (`CREDENTIALS_OVERWRITE_ENDPOINT_AUTH_TOKEN_FILE`),
  and `CREDENTIALS_OVERWRITE_PERSISTENCE=true`, which keeps it encrypted in the `settings` table;
- `cluster-helper-mtls` is imported with empty fields; n8n fills empty fields from the overwrite of
  the type `httpSslAuth` on every run;
- the `push-client-certificate` sidecar posts `n8n-tls` at start and when the files change (checked
  every 30 s), only when the certificate matches its key; it logs the serial number and expiry;
- `n8n-tls` is out of the reload annotation; Traefik answers 403 on `(?i)^/+credentials-overwrite`
  (n8n's router ignores case: `/CREDENTIALS-OVERWRITE` reached the endpoint locally).

Tested with n8n 2.50.6 locally, a webhook workflow calling an mTLS server that returns the client CN:

```
before push:                      {"message":"Error in workflow"}
wrong token:                      401
uppercase path, wrong token:      401
sidecar: Pushed client certificate into n8n serialNumber ...782C
after v1 push:                    {"cn":"n8n-v1"}
after swap to v2, no restart:     {"cn":"n8n-v2"}
after n8n restart, no sidecar:    {"cn":"n8n-v2"}
settings: credentialsOverwrite 1816 contains BEGIN: false
v1 cert + v2 key: Client certificate does not match its key, retrying
```

The renewed certificate is used on the next run without a restart, survives a restart, and is stored
encrypted.

## 2026-12-03 21:15 UTC — Traefik → our services over mTLS, step 1

Backends behind `ingressRoutes` that are our Node.js services: cluster-helper (api, webhook-endpoint,
auth, mcp, s, static .senaev.com), vpn-subscription (vpn-subscription.senaev.com) and nextjs-app
(senaev.com, senaev.ru). The others are third-party images (n8n, Jellyfin, qBittorrent, Grafana,
Vault, OpenCode, OMP behind nginx, the test echo servers).

Traefik cannot switch in the deploy that adds the mTLS routes: traefik and the services deploy as
separate releases, and the images roll out after Helm. So step 1 adds both sides and keeps the routes
on port 3000; step 2 flips the routes and removes port 3000.

Checked in the Traefik 3.2 CRD provider and the chart: ServersTransport Secrets are read in the
ServersTransport's own namespace (`traefik`), the CA from `tls.ca` or `ca.crt`, and the Role already
lets Traefik watch Secrets and ServersTransports there, so a renewal of `traefik-tls` applies to the
next connection. `serverName` is required: the ExternalName ends with a dot.

`createPublicRoutes` creates the OAuth servers and the transfer gate once, and both listeners register
the same plugin. The mTLS rejection logs now have the route pattern, not the URL: the vpn-subscription
path is its secret.

nextjs-app is left out, see README.

`helm template` of the traefik chart before and after: no line removed, only `traefik-tls` and the two
ServersTransports added. A route with `mtls: true` to a service outside `mtlsBackends` fails:

```
Error: execution error at (traefik/templates/routes.yaml:37:14): route senaev.com: senaev-com/nextjs-app is not in mtlsBackends
```

## 2026-12-03 21:15 UTC — One reloader per namespace instead of vault-reloader

vault-reloader read every Secret, including `pki/internal-ca`: its chart has only a cluster-wide mode
and a single-namespace one (`watchGlobally: false`). `ignoreNamespaces`, `namespaceSelector` and
`resourceLabelSelector` only filter what it acts on, not its RBAC. The owner chose one reloader per
namespace with reload annotations: the reloader 2.2.8 subchart is now in the `senaev-com`, `vpn` and
`telemetry/vm-stack` charts with `watchGlobally: false` (a Role in its own namespace, no ClusterRole),
and is gone from the vault chart. `clickhouse-logs` is in `telemetry` too, so the vm-stack one covers
it. The Datadog agents lost their reload annotation: the API key almost never changes, and a manual
`rollout restart` covers that.

## 2026-12-03 21:10 UTC — n8n → cluster-helper on mTLS

n8n 2.50.6 can present a client certificate: the credential type `httpSslAuth` ("SSL Certificates",
fields `ca`, `cert`, `key`) and the HTTP Request option `provideSslCertificates` (versions 3 to 4.5).
So nothing is set in the n8n UI:

- cert-manager issues `n8n-tls` (`n8n.senaev-com.svc.cluster.local`, client auth);
- the `provision` initContainer writes the credential JSON with `node` from the mounted Secret and
  imports it as `cluster-helper-mtls`;
- `daily-overview` and `job-search-round` call `https://cluster-helper.senaev-com.svc.cluster.local:8443`;
- the reloader restarts n8n when `n8n-tls` changes, because the db keeps a copy of the certificate.

cluster-helper: `GET /send-daily-overview` and `POST /job-search/round-report` moved to the mTLS server in
a scope that allows only `N8N`. The internal server `:80` serves only the kubelet health checks; the
Service port 80 and the n8n NetworkPolicy rule on 80 are removed, and n8n is allowed on 8443.

Risk: a restart by the reloader stops a running execution (a job search round takes up to 60 minutes).
A renewal comes about every 4 days.

## 2026-12-03 18:00 UTC — kube-state-metrics collectors trimmed; two open items dropped

Kept only the collectors whose `kube_*` families the rendered vm-stack alert rules and dashboards use:
configmaps, daemonsets, deployments, horizontalpodautoscalers, ingresses, jobs, namespaces,
networkpolicies, nodes, persistentvolumeclaims, persistentvolumes, poddisruptionbudgets, pods,
replicasets, resourcequotas, services, statefulsets. Dropped, no rule or panel uses them:
certificatesigningrequests, cronjobs, endpointslices, leases, limitranges, mutating and validating
webhook configurations, replicationcontrollers, storageclasses, volumeattachments. `configmaps` stays
because the "Kubernetes Resource Count" panels of both Kubernetes Views dashboards count them.

The owner rejected the per-route caller list design (`config: { mtlsClients }`), so it is no longer an
open item. The owner also dropped the follow-up on the first renewal of `vmagent-tls` and
`nextjs-app-tls`.

## 2026-12-03 17:30 UTC — RBAC audit: Datadog could patch every Deployment

A one-time script read every Role, ClusterRole and binding and listed who can read Secrets directly or
indirectly (pods, exec, workloads, Jobs, ServiceAccount tokens, impersonate, RBAC). Only one finding
was not expected:

```
*            sa datadog/datadog-cluster-agent                             workloads:patch                                    ClusterRoleBinding /datadog-cluster-agent -> ClusterRole datadog-cluster-agent
...
{'apiGroups': ['apps'], 'resources': ['deployments'], 'verbs': ['list', 'get', 'watch', 'patch']}
labels: datadog-3.223.1 datadog
```

The rule is the chart's language-detection rule (`datadog.apm.instrumentation.language_detection`),
which only adds annotations. Disabled in #394; the rendered chart then has no `patch` rule. All other
lines are the accepted controllers or Roles limited to their own namespace (see README).

## 2026-12-03 16:30 UTC — mTLS allowlist in the senaev-utils helpers (#393)

#393 merged as 98945bcf. `createMtlsFastifyServer` requires `allowedCallers`;
`createMtlsScopeForFastifyServer(server, callers, registerRoutes)` replaces the hand-written
`server.register(... registerMtlsCallerAllowlist ...)` scopes. Caller lists unchanged. `callers.ts` is
now `MTLS_CLIENTS.ts`; the certificate description comments in the Helm templates were removed.

The owner asked to return the scope instead of the callback. Rejected after a test against Fastify 5.12:
routes added to the returned scope ran without its hook, so a caller that was not allowed got 200.

```
addError=none right=200 wrong=200
```

## 2026-12-03 15:50 UTC — Traefik reads only `traefik`; old routes removed (#390, #392)

#390 (3ea1f5b5) moved every route into the traefik chart behind ExternalName Services; Traefik watches
and reads Secrets only in `traefik`. #392 (b6b6ade4) removed the old route objects from the app charts.
Both deploys succeeded, and every host answered with the same code as before:

```
      Tests  5 passed (5)
qbittorrent.senaev.com 200
...
grafana.senaev.com 302
alertmanager.senaev.com 401
vault.senaev.com 307
...
s/1bxsl9 302
grafana redirect: https://grafana.senaev.com/login
```

The owner's check after #390 and #391:

```
traefik: yes
senaev-com: no
telemetry: no
test: no
vault: no
vpn: no
pki: no
no
```

The last `no` is the Datadog Cluster Agent in `pki`.

## 2026-12-03 15:30 UTC — Secret RBAC narrowed (#389, #391)

#389 (3b701752) narrowed vm-operator, vmagent, Grafana, kube-state-metrics and (for now) Traefik. The
owner's audit afterwards showed one more reader of `pki`, the Datadog Cluster Agent, fixed by #391
(3808f894, `collectSecretMetrics: false`):

```
CAN list SECRETS IN pki: datadog/datadog-cluster-agent
CAN get SECRETS IN pki: kube-system/generic-garbage-collector
CAN list SECRETS IN pki: kube-system/generic-garbage-collector
CAN get SECRETS IN pki: kube-system/namespace-controller
CAN list SECRETS IN pki: kube-system/namespace-controller
CAN list SECRETS IN pki: kube-system/resourcequota-controller
CAN get SECRETS IN pki: pki/cert-manager
...
CAN get SECRETS IN pki: vault/vault-reloader
CAN list SECRETS IN pki: vault/vault-reloader
--- done
```

The rest are accepted (README, "Who can read the CA key"). The delete of the old vmagent ClusterRole and
binding hung on `apps.victoriametrics.com/finalizer`; the owner patched the finalizers away. All 55 scrape
targets stayed up.

## 2026-12-03 13:16 UTC — Out-of-scope callers updated

Alertmanager and qBittorrent moved to cluster-helper's `8443` (#372, 471e6ead), and vmagent and
nextjs-app to obsidian-sync's `8443` (#375). The #372 deploy (run 47064675111) skipped vm-stack after
clickhouse-logs failed. #384 made the deploy keep going, and run 47080283969 deployed everything:

```
deploy (telemetry, telemetry/clickhouse-logs, telemetry/vm-operator, telemetry/vm-stack): success
```

After it, Alertmanager webhook failures were 0 and deliveries 6 in 10 minutes. Still plain: n8n →
cluster-helper `:80`, kubelet probes, Traefik, cluster-helper → mcp-grafana `:8000`, n8n → prompt API.

## 2026-11-22 16:10 UTC — Certificate alerts added

The user asked to add the cert-manager alerts to the docs pull request (#275). Added: a `VMServiceScrape`
`cert-manager` in `telemetry/vm-stack/templates/scrape.yaml` (namespace `pki`, port `http-metrics`, label
selector of the controller Service; `honorLabels: true` so the `namespace` label stays the namespace of the
Certificate; it lives in vm-stack because the CRDs come from the telemetry release, which deploys after
`pki`), and the group `internal-certificates` in `senaev-com/templates/alerts.yaml`: `certificate-not-ready`
(`certmanager_certificate_ready_status{condition="True"} == 0` for 15 min), `certificate-expires-soon`
(`expiration_timestamp - time() < 2 days`; a leaf renews at 3 days left) and `certificate-metrics-unavailable`
(`absent(...)` for 15 min). `npm run check:helm` passes and the templates render; the rules are not run
against real data before the deploy (no `promtool` here). To check after the deploy: the target is up and
the metrics have six series.

## 2026-11-22 15:41 UTC — Merged, deployed and verified

Pull request #272 was merged; its own Deploy run failed in the image builds because #267 was merged right
after it (the build step refuses a commit that is no longer the head of `main`). The run of #267 built all six
images and deployed every release, so the change went out with it. Checked after the deploy:
- Datadog logs: all services listen on the new ports; no real errors or warnings (only `npm notice`,
  `exiting on signal 15` of the old pods and an ssh identity line, all on stderr).
- Datadog metrics: zero container restarts; every deployment at full availability (a short dip for the
  `Recreate` of code-tools).
- `npm run test:smoke` passes.
- `kubectl get certificate -A` (run by the user):

```
NAMESPACE    NAME                      READY   SECRET                    AGE
pki          internal-ca               True    internal-ca               15h
senaev-com   cluster-helper-tls        True    cluster-helper-tls        15h
senaev-com   media-server-helper-tls   True    media-server-helper-tls   29m
senaev-com   obsidian-sync-tls         True    obsidian-sync-tls         15h
senaev-com   senaev-code-tools-tls     True    senaev-code-tools-tls     29m
vpn          vpn-subscription-tls      True    vpn-subscription-tls      24m
```

All six are ready. The user then tested each edge by hand: a vpn-subscription Telegram message, a code tool
call from ChatGPT and a torrent file delivered to senaev-media all work, and deleted the two Vault
properties of the removed tokens. The project is done; the cert-manager alerts are a later follow-up.

## 2026-11-22 14:30 UTC — Review fixes before the merge

A review of the pull request (six reviewers) found one defect: code-tools lost its 4 MiB body limit. Fixed with
`createCodeToolsMtlsServer` (limit 4 MiB, a test with a 2 MiB body), the stale `EXPOSE 8080` of the code-tools
image was corrected, and the three tests of a caller without a certificate were rewritten to use a client that
trusts the test CA (`fetchWithoutClientCertificate`), so they really test the client certificate. The user
chose to skip two non-blocking points: the deploy-order windows (a few minutes of failed calls, they heal) and
the open `chatId` of the Telegram route (not new; now limited to vpn-subscription).

## 2026-11-22 10:00 UTC — Implemented, pull request opened

All three edges are implemented in one branch. Shape, in short:
- `registerMtlsCallerAllowlist` moved to `senaev-utils/src/utils/mtls` (it logs with `request.log` now);
  `createMtlsFastifyServer` got an optional `bodyLimit`.
- code-tools: `registerCodeToolsRoutes` (routes), `registerProtectedCodeToolsRoutes` (allowlist + routes, mTLS
  8443), `createHealthServer` (plain 8081, only `/health`), `runCodeToolsServer`. The bearer token, `env.ts` and
  `vitest.setup.ts` are gone; tests use `createTestCodeToolsServer` (plain instance, `inject`).
- media-server-helper: `registerTorrentFileRoutes` (allowlist + route), mTLS on 8443, no plain port, NetworkPolicy
  from cluster-helper, no `request.body` in the log.
- cluster-helper: `createCodeToolsApi(client)`, the torrent outbox takes a client, `createServiceClient(origin)` in
  `run.ts` makes one client for each callee from the shared watcher; `createMtlsServer` with
  `registerSendTelegramMessageRoute` (shared with the internal server) and `ALLOWED_CALLERS = [vpn-subscription]`.
- vpn-subscription: `createClusterHelperTelegram`, its own watcher and client; the ExternalName Service is deleted.
- Helm: new Certificates, mounts at `/etc/mtls`, `CODE_TOOLS_URL`, `MEDIA_SERVER_HELPER_URL`, `CLUSTER_HELPER_URL`,
  NetworkPolicy rules; `codeTools.secrets` removed from values and schema; the Vault key is no longer read.
- The loggers of code-tools and media-server-helper are typed as `FastifyBaseLogger`, as in obsidian-sync, so that
  a plain `Pick<FastifyInstance, ...>` accepts the instance.

`npm run simple-checks` passes (250 test files, 2071 tests). Not yet verified on the cluster.

## 2026-11-22 01:20 UTC — Plan final: no open questions

The user agreed to delete the ExternalName Service `cluster-helper` in the `vpn` namespace together with the
switch of vpn-subscription to the real name over mTLS. The plan in the README has no open questions now.

## 2026-11-22 01:10 UTC — Answers to the open questions

- code-tools: a second Fastify instance on a plain port that serves only `/health` (like obsidian-sync), and the
  mTLS port for everything else.
- media-server-helper: close plain port 3000, serve only mTLS on 8443.
- nextjs-app → obsidian-sync is left for a later change, because its client is in another repo. The pull request
  covers three edges, not four, and plain 8080 keeps `?note=`, `?file=` and `/metrics`.
- The key of the code-tools server stays readable by its own shell tools: accepted.
- `media-server-helper` stops logging the whole request body on an invalid request, in this pull request.
- Open: the ExternalName Service `cluster-helper` in the `vpn` namespace. The user asked what it is; the README
  now explains it and still proposes to delete it.

## 2026-11-22 01:00 UTC — Project started: scope and delivery decided

The user asked for mTLS between all self-written Node.js containers of this repo. An inventory of all
service-to-service calls (read-only, from the code and the Helm templates) found four Node-to-Node edges
left besides the finished cluster-helper → obsidian-sync: cluster-helper → code-tools (bearer token),
cluster-helper → media-server-helper (no authentication), vpn-subscription → cluster-helper (NetworkPolicy
only) and nextjs-app → obsidian-sync (other repo). Callers that cannot present our certificate (n8n,
Alertmanager, qbittorrent's `curl`, the kubelet probes, vmagent, Traefik) stay on plain HTTP.

The user chose all four edges and one pull request for everything. The README has the plan and the open
questions (code-tools probe, media-server-helper port, the cross-repo rollout of nextjs-app, the
ExternalName Service, the key in the code-tools container, a body logged by media-server-helper).
