# Worklog

## 2026-12-23 12:45 — The owner answered the questions and added a memory cache and statistics

Decided by the owner in the chat (details in `2026-12-23-12-29-questions.md`): a lost edit stays lost as
today but gets a log and a metric; history for 90 days, up to 3 GB; one shared token; no backup here,
because there is one in Git; no file size limit, with an alert over 10 MB; a memory-first vault where a
file stays for one day after its last use; statistics in Grafana.

Chosen by the agent, to be approved with the pull request:

- A write goes to the disk before the answer, so a crash loses nothing.
- The cache holds at most 256 MB, and files over 10 MB are never cached: with no size limit, one file
  could otherwise take the memory of the node (3.2 GB available on hetzner).
- Only the last replaced version of a file over 10 MB is kept, so it cannot push out the history.
- The cache is built first. All reads and writes must go through one module for it, and the sync
  server needs the same module to see the changes of the MCP tools.
- The size alert stays at 4.5 MB until `ob` is removed, because Obsidian Sync rejects files over 5 MB.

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
