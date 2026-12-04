# 2026-12-03 — Prowlarr RuTracker login failure

- [x] Identify where the original RuTracker search failed and verify the query against RuTracker alone.

## Goal

Prowlarr queried Kinozal and RuTracker at 19:57:54 UTC. Kinozal was reported working. At
20:01:54 UTC, Prowlarr stopped the `rutracker.net` search in `RuTracker.DoLogin()` with the
following exception.

```text
[v2.3.5.5327] NzbDrone.Core.Indexers.Exceptions.IndexerAuthException: RuTracker Auth Failed
```

## Context

The [Prowlarr deployment](../../provisioning/helm/senaev-com/templates/prowlarr.yaml) ran
version 2.3.5.5327. The
[FlareSolverr deployment](../../provisioning/helm/senaev-com/templates/flaresolverr.yaml)
ran version 3.4.6 in the same namespace. The logs came from Grafana and a Node Shell MCP
command approved in Telegram.

Prowlarr logs `Invalid Credentials` for an indexer authentication exception. The
RuTracker implementation falls back to `RuTracker Auth Failed` when the response lacks
the expected signed-in marker and a recognized tracker error.
[Prowlarr login implementation](https://github.com/Prowlarr/Prowlarr/blob/v2.3.5.5327/src/NzbDrone.Core/Indexers/Definitions/RuTracker.cs#L103-L113)

## Plan

1. **Cloudflare interrupts the login flow.** A challenge page or a solver timeout at the
   failing login would confirm this path. Check which request used the configured
   FlareSolverr proxy and correct any proxy or solver failure identified by the trace.
2. **RuTracker rejects the account login.** Confirm with a tracker-supplied rejection
   or a login attempt against the same mirror in a browser. Update the stored login
   only if the account check shows that the credentials need correction.

## Verification

- Use the loopback Prowlarr API to run one `POST /api/v1/indexer/test` for the
  configured RuTracker indexer. Capture the tracker response statuses and login markers
  with file logging temporarily set to Trace, then restore the previous level.
- Repeat the original query through `GET /api/v1/search` with only the RuTracker
  indexer selected. Record the result count and any RuTracker errors.

## Result

The saved Debug log shows that Prowlarr called FlareSolverr for the RuTracker search
at 19:57:54 UTC and for the login at 19:59:10 UTC. Prowlarr then reported
`RuTracker Auth Failed` at 20:01:54 UTC. The original login response is unavailable,
so the exact cause of the failure remains undetermined.

The approved test started at 21:00:33 UTC. Prowlarr received HTTP `403` on both the
search and login endpoints, used FlareSolverr, and reached a page carrying RuTracker's
signed-in marker. The test API returned HTTP `200`, and the command restored the
previous `debug` level.

FlareSolverr logged the removed-`headers` warning in both the failed search window and
the successful test. The installed solver version logs the warning and continues
handling the request. [FlareSolverr request handling](https://github.com/FlareSolverr/FlareSolverr/blob/v3.4.6/src/flaresolverr_service.py)

At 21:26:28 UTC, the read-only replay of the original query against RuTracker alone
returned HTTP `200` with 34 results, all attributed to RuTracker.

[Investigation worklog](project-worklog.md)
