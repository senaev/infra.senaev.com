# RuTracker login failure worklog

## 2026-12-03 21:26 UTC — Original search succeeded against RuTracker alone

A fresh Telegram approval let Node Shell check the saved Debug log and replay the
original query through Prowlarr with only RuTracker selected. The saved log places
the original failure after FlareSolverr was called for both search and login.
The replay returned 34 RuTracker results in six seconds.

```text
Original search Debug log (19:57:30–20:02:20 UTC)
Debug entries in window: 10
2026-12-03 19:57:54 (pod time) FlareSolverr invoked for RuTracker search
2026-12-03 19:57:54 (pod time) RuTracker search dispatched
2026-12-03 19:59:10 (pod time) FlareSolverr invoked for RuTracker login
2026-12-03 20:01:54 (pod time) RuTracker authentication failed
RuTracker-only replay started at 2026-12-03T21:26:28+00:00
RuTracker search API status: 200
Search results: 34
Results attributed to RuTracker: 34
Replay window ended at 2026-12-03T21:26:34+00:00
```

## 2026-12-03 21:14 UTC — Original search replay approval expired

The separate read-only replay request reached its Telegram approval deadline. The
successful indexer test still establishes that the configured login worked during
the test window. The original query remains open for end-to-end verification.

```text
"completionReason":"approval_expired","finishedAt":"2026-12-03T21:14:36.508Z"
```

## 2026-12-03 21:03 UTC — RuTracker test passed from the pod

Ran a single RuTracker test through the localhost API on a port-forward to Prowlarr.
The approved command printed selected statuses and markers and restored the previous
file log level after the test. Excerpt from Node Shell output follows.

```text
Running one RuTracker indexer Test at 2026-12-03T21:00:33+00:00
RuTracker Test API status: 200
Restored file log level: debug
...
Tracker response: GET rutracker.net/forum/tracker.php -> HTTP 200
Tracker response: GET rutracker.net/forum/tracker.php -> HTTP 302
Tracker response: GET rutracker.net/forum/tracker.php -> HTTP 403
Tracker response: POST rutracker.net/forum/login.php -> HTTP 302
Tracker response: POST rutracker.net/forum/login.php -> HTTP 403
Observed: Prowlarr used FlareSolverr for a RuTracker request
Observed: Cloudflare challenge page marker
Observed: RuTracker signed-in page marker
Observed: FlareSolverr removed-headers warning
```

The trace confirms a successful login through the configured path after a Cloudflare
challenge. Grafana recorded the same solver warning at 21:01:46 UTC.

## 2026-12-03 20:01 UTC — Original search failed at login

Grafana recorded the search start at 19:57:54 UTC and the RuTracker exception at
20:01:54 UTC. The FlareSolverr warning fell between those events. The warning entry
contains no tracker URL.

```text
2026-12-03 19:59:10 WARNING  Request parameter 'headers' was removed in FlareSolverr v2.
...
[v2.3.5.5327] NzbDrone.Core.Indexers.Exceptions.IndexerAuthException: RuTracker Auth Failed
```
