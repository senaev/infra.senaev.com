# Worklog

## 2026-12-23 12:29 — Project created, draft design

The owner asked to replace the Obsidian Sync implementation with our own: the container is the only
control plane, clients use a token from Vault, the plugin is the client, conflicts are resolved as
today. They asked for questions and suggestions before the design is final.

Proposed by the agent, not confirmed yet: build our own server and client instead of LiveSync; the
server never merges, it rejects a write to an old version; long polling instead of a WebSocket; a
direct route from Traefik to `obsidian-sync`; both syncs run in the container during the move.

Conflicts are rare. Logs of the `obsidian-sync` container in ClickHouse, 2026-11-22 to 2026-12-23:

```
upload        3648
downloaded    3154
deleting       240
disconnected   186
rejected         2   (both .json)
merging          1   (.md)
```

There is no `Merge successful` or `Merge failed` line, so in that one case the client found nothing to merge.

The conflict rules come from `cli.js` of `obsidian-headless` 0.0.14 (npm, `UNLICENSED`), read for its
behavior only. In that code the merge returns only the text of `patch_apply` and ignores its list of
failed patches, so an edit that does not fit is lost silently.
