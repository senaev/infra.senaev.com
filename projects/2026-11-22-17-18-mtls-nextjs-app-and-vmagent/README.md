# 2026-11-22 — mTLS for nextjs-app and vmagent, and the plain port of obsidian-sync closed

- [ ] All traffic to obsidian-sync is mutual TLS, so plain HTTP `:8080` of obsidian-sync can be closed, and no pod can read published notes or the vault metrics without a certificate of the private CA.

## Current status

Done and deployed. The goal box stays unchecked until the first renewal of `vmagent-tls` and
`nextjs-app-tls` is seen (due 2026-12-04 to 12-07).

- vmagent scrapes obsidian-sync over mTLS on `8443`.
- #375 (merged as 2cbd4368) moved nextjs-app to `8443` and closed plain `8080` in the code,
  the Service and the NetworkPolicy.
- obsidian-sync has one mTLS port, `8443`, with an allowlist per route scope: the vault API
  scope, the published-file scope (only `nextjs-app.senaev-com.svc.cluster.local`), and a root
  allowlist `ALL_CALLERS` for the 404 handler.
- nextjs-app uses option B: `createMtlsClient` and `watchTlsCredentials` of senaev-utils in
  `nextjs-app/utils/Notes/notesRemoteFetch.ts` (#379 linked senaev-utils into nextjs-app). The
  URL is the constant `NOTES_REMOTE_URL`.

## Goal

The two earlier projects moved every edge between our Node.js services to mTLS
([inter-service certificate authentication](../2026-11-15-11-00-inter-service-certificate-authentication/README.md),
[mTLS between the Node.js services](../2026-11-22-01-00-mtls-between-node-services/README.md)).
Two callers of obsidian-sync are still on plain HTTP `:8080`, the last open edge:

- **nextjs-app** (`senaev.com`, published notes and files): `GET /?note=<name>` and `GET /?file=<name.ext>`, no authentication.
- **vmagent** (`/metrics`): the labels of `obsidian_vault_largest_file_bytes` hold a vault file path. Today nextjs-app can read them too.

The result: plain `:8080` of obsidian-sync is gone. vmagent uses the shared vault API listener, and Next.js uses the same listener, in its own route scope.

## Context before the migration

- obsidian-sync runs two Fastify instances (`obsidian-sync/src/server/runVaultServer.ts`): mTLS `:8443` with the protected routes (allowed caller: cluster-helper only) and plain `:8080` with `registerPublicVaultRoutes` (the published-file routes and `/metrics`). The `TODO` there points at this project.
- `registerMtlsCallerAllowlist` applies to the whole listener. The owner approved adding vmagent to the shared vault allowlist. Each route group is a Fastify scope with its own allowlist, so Next.js shares port `8443` and reaches only the published files. The owner asked for no extra port per caller.
- nextjs-app: Deployment in `senaev-com/templates/nextjs-app.yaml`, `NOTES_REMOTE_URL=http://obsidian-sync:8080`, node `hetzner`. The app is in [`nextjs-app/`](../../nextjs-app/): `const/NOTES_REMOTE_URL.ts`, `utils/Notes/getNoteFromRemote.ts`, `utils/Notes/checkNoteExistsOnRemote.ts` and `app/(pages)/notes_file/[id]/route.ts` all use the global `fetch`. Image `ghcr.io/senaev/nextjs-app:latest`, Node 24, Next.js 16.
- vmagent: the operator runs it on **senaev-madrid** (`telemetry/vm-stack/values.yaml`, `vmagent.spec`). The scrape is `VMServiceScrape obsidian-sync` (`senaev-com/templates/obsidian-sync.yaml`, port `http`, `/metrics`). The targets are pod IPs, so the TLS server name must be set by hand. vmagent is `v1.136.0`; before v1.136.1 it did not use a rotated client certificate on a kept-alive connection ([VictoriaMetrics#10393](https://github.com/VictoriaMetrics/VictoriaMetrics/issues/10393)). Our leaves last 7 days and rotate at day 4.
- obsidian-sync has no kubelet probe, so nothing else needs the plain port. Nothing else in the repo calls `obsidian-sync:8080` (`grep`: only `nextjs-app.yaml`). cluster-helper reaches the vault on `:8443`.
- Certificates: `global.internalMtlsCertificate` in `provisioning/helm/global-values.yaml` (168 h, renew 72 h). cert-manager alerts exist now (`certificate-not-ready`, `certificate-expires-soon`), so a failed renewal of the new leaves is visible.
- The nodes: obsidian-sync, nextjs-app and cluster-helper are on hetzner; vmagent is on senaev-madrid (a sensitive node). This change touches pods only, no network setting.

## Plan

Migrate the Next.js source and deployment into this repository in a separate PR
before changing the transport.

1. **Obsidian Sync listeners.** Serve metrics on the existing mTLS listener (`8443`)
   and add vmagent to its shared allowlist. Keep `8080` for published files until
   the checked-in Next.js configuration is reconciled with the deployed mTLS setup.
2. **NetworkPolicy.** Permit cluster-helper and vmagent to reach `8443`. Next.js
   keeps access to the published files during this change.
3. **Certificates** (client only, the same settings): `nextjs-app-tls` in `senaev-com` (`internal-mtls.yaml`) and `vmagent-tls` in `telemetry` (the vm-stack chart, because a Secret is namespaced and vmagent mounts it from its own namespace).
4. **vmagent.** Mount the Secret through `vmagent.spec.secrets` (appears at `/etc/vm/secrets/vmagent-tls/`). The scrape becomes `scheme: https`, port `https`, `tlsConfig` with `caFile`, `certFile`, `keyFile` and `serverName: obsidian-sync.senaev-com.svc.cluster.local`. Use vmagent `v1.137.0`, which includes the fix for #10393.
5. **nextjs-app.** The way is open question 2 below. The URL of obsidian-sync's mTLS port is the constant `NOTES_REMOTE_URL` in `nextjs-app/const/NOTES_REMOTE_URL.ts`, not an environment variable, and the plain `http://obsidian-sync:8080` is gone from the chart.
6. **Tests.** Verify vmagent can reach metrics and the vault API over mTLS,
   and an unlisted client certificate cannot reach either. Verify that nextjs-app
   reaches the published files over mTLS on 8443 and nothing else, and that
   obsidian-sync has no plain HTTP listener left.
7. **Docs and cleanup.** Update `AGENTS.md` (the mTLS table and the plain-port sentence), the comment in `obsidian-sync.yaml`, and the phase 1 follow-up in `projects/2026-11-15-11-00-inter-service-certificate-authentication/README.md` (📌 to ✅). Delete nothing in Vault: there is no token.

## Decisions

✅ **2. How does nextjs-app get its certificate?** Option B, in #375.
- **A. A sidecar in the nextjs-app pod (recommended).** A small proxy of our own (a new top-level service in this repo, built by the same CI, using `createMtlsClient` and `watchTlsCredentials` from senaev-utils) listens on `127.0.0.1:8080` and forwards `GET` to `https://obsidian-sync.senaev-com.svc.cluster.local:8443` with the client certificate. nextjs-app then uses `NOTES_REMOTE_URL=http://127.0.0.1:8080` and keeps using the global `fetch`. The key is only in the sidecar, not in the public-facing container. One pull request here, one deploy. Cost: a new image to keep (about 60 lines plus tests) and a small extra memory request.
- **B. Change the app.** `nextjs-app` uses `createMtlsClient` from the local `senaev-utils` package for the three fetches, with a certificate watcher and the Secret mounted into the app container. The coordinated infra deployment builds the app and obsidian-sync images and applies the Helm changes. Verify the standalone Next.js build bundles or traces `senaev-utils`, `undici` and `pino`.

✅ **3. Name of the sidecar service.** Not needed: option B has no sidecar.

## Verification

- A published note and a published file are served by the site (`https://senaev.com/notes/<name>`, a `notes_file` image), and `npm run test:smoke` passes.
- `up{job="obsidian-sync"}` is `1` in Grafana and `obsidian_vault_largest_file_bytes` still has series after the deploy.
- A request without a certificate, or with an unlisted client identity, fails on `:8443`. The plain listener no longer serves vault metrics.
- `grep` finds no use of `obsidian-sync:8080`; the Service has no `http` port; `kubectl get certificate -A` lists `nextjs-app-tls` and `vmagent-tls` as ready.
- **Rotation:** force one renewal of `vmagent-tls` (the user runs `cmctl renew vmagent-tls -n telemetry`, or deletes its Secret) and check that `up{job="obsidian-sync"}` stays `1` and no `certificate-not-ready` alert fires. Do the same for `nextjs-app-tls`: the notes keep loading.
- No errors in Datadog logs of obsidian-sync, nextjs-app and the sidecar after the deploy.

## Risks

- vmagent restarts when the new Secret is mounted (the operator rolls it): a few minutes without scraping on senaev-madrid. No node network setting changes.
- The Obsidian Sync and vmagent charts may roll out at different times. Scraping may briefly fail while the new target and client certificate mount come up.
- Verify rotation of `vmagent-tls` after deployment. The patched vmagent should use the renewed client certificate without a restart.
- Rollback is `git revert`: the old chart and the plain port come back together. Nothing is deleted in Vault, so nothing needs restoring.

## Result

Verified after deploy run 46985859030 (main 016b07e8, with #375 and #373): the senaev-com
release deployed, `npm run test:smoke` passed 5/5, and a published notes page answered 200.

Open:

- The first renewal of `vmagent-tls` and `nextjs-app-tls` (Verification, Rotation) is due 2026-12-04
  to 12-07. A forced `cmctl renew` is not needed: the older leaves already renew in place without
  restarts (see [inter-service certificate authentication](../2026-11-15-11-00-inter-service-certificate-authentication/README.md)).
  Check `up{job="obsidian-sync"}` and the notes pages after that date.
