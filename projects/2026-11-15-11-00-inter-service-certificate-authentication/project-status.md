- [x] Replace the shared token between cluster-helper and obsidian-sync with internal mTLS (cert-manager, private CA, caller allowlist).

## Stage

Deployed and verified in production on 2026-11-22. Follow-ups are open.

## Completed

- [PR #203](https://github.com/senaev/infra.senaev.com/pull/203) merged; the Deploy run passed in all jobs, `pki` and `senaev-com` included.
- `cluster-helper-tls` and `obsidian-sync-tls` are `READY=True`; no pod uses the old Secret name.
- obsidian-sync serves the protected API on 8443 with mTLS and only the published-file and `/metrics` routes on 8080; the bearer token is removed from the code, the charts and the Secret wiring. (Since #375, 8080 is closed and all routes are on 8443.)
- `npm run test:smoke` passes (short link and static files go through the mTLS client); a vault read through the Obsidian MCP connector works; Datadog logs show both mTLS listeners and no errors.

## Follow-up (nonblocking)

- Narrow the six ServiceAccounts that can read the CA key or all Secrets (vm-operator, vm-stack-grafana, vmagent, traefik-ingress-controller, vault-reloader, kube-state-metrics): a follow-up PR.
- Done since: the RBAC check (2026-12-03: no application or LLM workspace account can read Secrets or create Certificates), leaf renewal in place without restarts (logs from 2026-11-26 on), the cert-manager alert rules verified on live data, the Vault properties `INTERNAL_TOKEN_BETWEEN_CLUSTER_HELPER_AND_OBSIDIAN`, `CLICKHOUSE_READER_PASSWORD` and `CLICKHOUSE_WRITER_PASSWORD` are deleted, nextjs-app and vmagent use mTLS (#375), cluster-helper's 8443 has routes and allowlists (#272, #372), OTel and ClickHouse use mTLS (#373, #386, #374). Details are in the README.
