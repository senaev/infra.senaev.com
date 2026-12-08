## 2026-12-03 13:16 UTC — #375 deployed and verified; renewal check open

#375 merged as 2cbd4368. Its own deploy was superseded; run 46985859030 (main 016b07e8) deployed it.
obsidian-sync now has one mTLS port, `8443`, for all callers, with an allowlist per route scope. This
follows the rule in `AGENTS.md`: each service has one mTLS port and checks the caller's name per route
group.

```
deploy (senaev-com, senaev-com): success
 ✓ ... https://senaev.com/notes/my_blog_post_senaev_speaks_12 answers 200
      Tests  5 passed (5)
notes page 200
```

The site serves published notes over the new path. The goal box stays unchecked until the first
renewal of `vmagent-tls` and `nextjs-app-tls` is seen (due 2026-12-04 to 12-07). No forced renewal:
the older leaves already renew in place without restarts.

## 2026-12-02 21:40 UTC — nextjs-app uses the mTLS client of senaev-utils

After #379 linked senaev-utils into nextjs-app, `notesRemoteFetch.ts` dropped its own `node:https`
client (it duplicated `TlsFiles`, `isSameTlsFiles`, the pair check and the agent swap) and uses
`watchTlsCredentials` and `createMtlsClient`: renewal, the certificate, key and CA check, and
graceful close of the old agent are tested in senaev-utils. Each request has a 30 s timeout. The
standalone build bundles undici and ships pino; a local run fails only on the missing
`/etc/mtls/tls.key`, as expected without the Secret.

## 2026-12-02 19:45 UTC — The obsidian-sync URL is a constant in nextjs-app

The owner asked to drop the `NOTES_REMOTE_URL` environment variable. The URL
`https://obsidian-sync.senaev-com.svc.cluster.local:8443` is now a TypeScript constant in
`nextjs-app/const/NOTES_REMOTE_URL.ts`; `createNotesRemoteFetch` takes the origin as an option, so
the integration test passes its own server instead of setting the variable.

## 2026-12-02 04:30 UTC — One port for every caller of obsidian-sync

The owner asked not to add a port per service but to check the caller's name on the shared port.
The published files moved from `8444` to `8443`: `registerVaultServerRoutes` puts the vault API and
the published-file route in two Fastify scopes, each with its own allowlist, and a listener-wide
allowlist of all callers covers the 404 handler. The `/*` catch-all is gone (it would collide with
the vault routes); nextjs-app only asks for `/?note=` and `/?file=`.

## 2026-12-01 21:10 UTC — Next.js over mTLS, plain 8080 closed (pull request)

The owner asked to move every possible edge to mTLS. Decided: a second mTLS listener `8444` on
obsidian-sync for the published files (a listener-wide allowlist cannot give nextjs-app the files
without the vault API), and a `node:https` client in nextjs-app instead of senaev-utils, so the
standalone build needs no new package. The client re-reads the mounted files on each call and
replaces its keep-alive agent when they change, which an integration test checks with real TLS.

## 2026-11-30 08:43 UTC — Correct the vmagent image tag

The Helm rollout issued `vmagent-tls`, but kube-state-metrics reported `ErrImagePull`
for vmagent `v1.136.1`. Docker Hub returned HTTP 404 for that tag and HTTP 200 for
`v1.137.0`, which includes the same certificate rotation fix. Use the published image.
The old vmagent kept running, and its Obsidian Sync HTTPS scrape was down because
it did not have the new certificate mount. All five public smoke tests passed.

## 2026-11-29 19:32 UTC — Reuse the vault mTLS listener for vmagent

The owner chose the existing port `8443` and approved adding vmagent to the shared
caller allowlist. vmagent and cluster-helper can both call the vault API and scrape
metrics. Port `8445` was removed from the proposed change.

## 2026-11-29 18:52 UTC — Prepared vmagent mTLS cutover

Added a metrics-only listener on `8445`, a client certificate in `telemetry`,
and HTTPS scrape configuration. The rendered stack was on vmagent `v1.136.0`;
the PR pins `v1.136.1` for the client certificate rotation fix. The Next.js chart
still uses `8080` on main, so the listener remains available for published files.

## 2026-11-22 21:55 UTC — Migrate the app before the mTLS change

The user chose to move `senaev.com` into infra and use the standard service deployment
pipeline before implementing mTLS. The app source and its chart now belong in the same
repository, so the direct mTLS client no longer needs a cross-repository release.

## 2026-11-22 17:18 UTC — Project started: plan written, three open questions

The user asked for a separate project and pull request for the last open mTLS edge, "nextjs-app and vmagent to
mTLS" (the follow-up of the two earlier mTLS projects). Research, read-only:
- obsidian-sync serves `registerPublicVaultRoutes` (`?note=`, `?file=`, `/metrics`) on plain `:8080`; its protected
  routes are on mTLS `:8443`. The caller allowlist is per instance, so the two callers cannot join the existing
  list (nextjs-app is public-facing and would get every vault route). Plan: one more mTLS instance for each
  caller (`:8444` files for nextjs-app, `:8445` metrics for vmagent), delete the plain instance.
- nextjs-app code is in `senaev/senaev.com` (three places call the global `fetch` with `NOTES_REMOTE_URL`).
  Two ways: a sidecar proxy in this repo (recommended; one pull request, key out of the public-facing
  container), or changing the app (another repository, rollout order across two repositories).
- vmagent is `v1.136.0` (checked in Grafana: `vm_app_version`). [VictoriaMetrics#10393](https://github.com/VictoriaMetrics/VictoriaMetrics/issues/10393)
  (a rotated client certificate is not used on a kept-alive connection) is fixed only from `v1.136.1`.
  The CRD of `VMServiceScrape` has `vm_scrape_params.disable_keep_alive` per endpoint, so the plan sets it for
  this scrape instead of bumping vmagent, and verifies one forced renewal.
- Nothing else calls `obsidian-sync:8080`; obsidian-sync has no kubelet probe.

Open questions are in the README (❓): one port or a per-route allowlist, the way nextjs-app gets its
certificate, and the name of the sidecar. No code yet.
