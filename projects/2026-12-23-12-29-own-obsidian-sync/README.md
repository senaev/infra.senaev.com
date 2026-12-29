# 2026-12-23 — Own Obsidian sync

- [ ] Replace Obsidian Sync with our own server in `obsidian-sync` and a client in the Senaev Personal Tools plugin.

**Status:** the owner approved the design. Stage 1 works in production: the whole service reads and
writes the vault through the store, which keeps files in memory for 1 second. Stage 2 is in progress: the
merge rules are ready (2.1), the client engine is next (2.2). The owner's answers are in [2026-12-23-12-29-questions.md](2026-12-23-12-29-questions.md).

## Goal

Today the `obsidian-sync` container is one more client of the paid Obsidian Sync service: it runs
the `ob` CLI (`obsidian-headless`). We want to own the whole path:

- The `obsidian-sync` container is the only control plane. It holds the vault and its history.
- Every device syncs with it through the Senaev Personal Tools plugin, with a token from Vault.
- Conflicts are resolved the way they are today, but each lost edit is logged and counted.
- The vault is memory-first: a file stays in memory for one day after its last use.
- A Grafana dashboard shows the cache, the reads and writes, the sync and the conflicts.
- The MCP tools, the Telegram post sync, the reminders and the static files keep their behavior.

Not in scope: several vaults, several users, live co-editing, a backup (the owner has one in a Git
repository), end-to-end encryption (the container must read the notes; the current setup passes no
encryption password either).

## Context

### Measured on 2026-12-23

| What | Value |
| --- | --- |
| Visible files in the vault | 4,109, of them 3,969 Markdown |
| Size | 70 MB, of them 9 MB Markdown |
| Largest file | 3.5 MB (Obsidian Sync allows 5 MB on the current plan) |
| Uploads / downloads by the container, 31 days | 3,648 / 3,154 |
| Conflicts seen by the container, 31 days | 1 Markdown merge started, 2 `.json` server changes rejected |
| Disconnects, 31 days | 186 |
| Free disk on hetzner, where the vault is | 13 GB |
| Free memory on hetzner | 3.2 GB of 8.1 GB; the container used up to 766 MB in the last 7 days |

The vault is small and conflicts are rare, so the design prefers simple and safe over fast.
Conflicts that a phone or a laptop merged itself are not in these numbers.

The devices are macOS and Android, all with Obsidian newer than 1.11.4.

### How conflicts are resolved today

Read from the code of `obsidian-headless` 0.0.14, the version published on npm now. The desktop and
mobile apps are closed and may differ. The package is `UNLICENSED`: we reimplement the behavior and
never copy its code.

The device that receives a server change while it has an unsynced change of its own decides:

| Case | Result today, and in our sync |
| --- | --- |
| The first sync of a device, and the server file is newer | The server version wins, whatever the type of the file. Otherwise the rules below apply, but Markdown is not merged: the local version stays |
| Markdown changed on both sides | Three-way merge with diff-match-patch: the diff from the last synced version to the local text is applied to the server text. A piece that no longer fits is dropped. If one side is empty, the other one wins |
| Markdown, no common version (created on both sides) | The server version wins if the local file is under 3 minutes old; otherwise the newer `mtime` wins |
| `.json` in `.obsidian/` | Merged by top-level key; the server value wins. If one side is not a JSON object, for example a list, the server version wins. The [Obsidian docs](https://obsidian.md/help/sync/troubleshoot) say the opposite: the local value wins |
| Any other file (image, canvas, SQLite) | The local version stays and is uploaded, so the last upload wins. The docs call this "last modified wins" |
| Changed on one side, deleted on the other | The change wins and the file comes back |
| A local file, a folder on the server | The local file is renamed to `… (Conflicted copy)` |
| A local folder, a file on the server | Today the server file is rejected. In our sync it is saved as `… (Conflicted copy)`, so nothing is lost |

The 3-minute rule matters for us: two devices can both create today's daily note from the template.

**New: a lost edit is visible.** After each merge, the client sends with the merged file how many
pieces were dropped, and the local text before the merge. The server counts it, logs the path, the
device and the number of pieces (never the text), and keeps that local text in the history.

The history keeps the local text of every merge, not only of those with dropped pieces, because the
count does not show every loss: when the server no longer has the edited line, the edit can go to a
similar line nearby, and it counts as applied. Today's client has the same limit.

**New: a more exact comparison of texts.** Today's client compares the local text with the last synced
one only roughly. Because of that, a merge can silently lose the edit of the other device between
several local edits. We use the normal comparison of the same library, which kept those edits in our
experiments.

### Existing solutions

None fits as a whole, because the server must hold plain files that our own code reads and edits.

| Solution | Why not |
| --- | --- |
| [Self-hosted LiveSync](https://github.com/vrtmrz/obsidian-livesync) | The most mature one. But the notes are chunks in CouchDB, so we would run CouchDB, its plugin and [livesync-bridge](https://github.com/vrtmrz/livesync-bridge), which calls itself unreleased and warns that its file watcher can miss changes |
| [avbel/obsidian-sync](https://github.com/avbel/obsidian-sync), [synch](https://github.com/hjinco/synch), [obsync](https://github.com/nanderLP/obsync) | The server stores only encrypted data, so the container could not read the vault |
| [khan990/self-hosted-obsidian-sync](https://github.com/khan990/self-hosted-obsidian-sync) | Plain contents, but in a database and blobs, not a vault folder. Skips `.obsidian`. A very young project |
| Syncthing, Git, Remotely Save | No merge like today's, and more manual work on phones |

So we write a small server and client, and reuse the parts that are hard to get right:

- `diff-match-patch-es` (Apache-2.0) for the same merge algorithm as today;
- `node:sqlite` and the atomic writes and file locks that `obsidian-sync` already has;
- the mTLS route from Traefik that `cluster-helper` already uses;
- BRAT and the pre-releases of the plugin for testing on devices.

## Design

```
Obsidian + Senaev Personal Tools (each device)
        │ HTTPS, shared bearer token
        ▼
Traefik (hetzner), host sync.senaev.com, only /sync/v1/
        │ mTLS, the existing port 8443
        ▼
obsidian-sync
   sync API ─┐
   MCP tools ├─► vault store ──► /vault        plain files: the truth
   Telegram, │   (memory cache)  /sync-state   index and history (SQLite) + old versions
   reminders ┘
```

### Vault store: the only controller of the files

Today each feature reads and writes files itself, in about 20 places. They all move to one module, the
vault store, which becomes the only code of the service that reads and writes `/vault`. The other
writer, `ob`, stays until the last device has moved; see [below](#while-ob-still-runs). When it is gone,
the memory is always right, and a file in memory is used without looking at the disk.

- An ESLint rule forbids file access elsewhere in the service, with a list of exceptions.
- One process: the Deployment has one replica with `strategy: Recreate`, so two never run together.
- The store tells the sync index and the Telegram post sync about each change that goes through it.
- At start, with an empty memory, the store compares the disk with the index once. After `ob` is gone,
  nobody edits `/vault` by hand on the node while the service runs: such an edit is not seen until a
  restart and can be overwritten. Use a device or the MCP tools.

### Memory cache, inside the store

This is the final state. While `ob` runs, the stricter rules of the next section apply.

1. **Read:** if the file is in memory, return it. Otherwise read the disk, keep it, return it.
2. **Write:** compare with the current contents, as in a read. If nothing changed, do not write.
   Otherwise write the disk first (atomically), then the memory, and only then answer. So a crash
   never loses a write that was confirmed.
3. **A file leaves memory one day after its last read or write.** Each use restarts the day. A
   restart of the container empties the cache, and it fills again on use.
4. **Memory limit: 256 MB** in total; over it, the least recently used files leave first. A file over
   10 MB is streamed from the disk and never cached. The whole vault is 70 MB, so in practice only
   the one-day rule works; the limit protects the node, because file size is now unlimited.

A search reads every note, so after the first search all Markdown (9 MB) is in memory and the
next ones do not read the disk.

### File tree in memory, inside the store

At the end of the project the store also keeps the file tree in memory: the path, size and time of every
file. Then a list, a search by name, `stat` and the file counts do not read the disk.

It is a separate class, not a part of the cache of the contents (`VaultFileMemoryCache`). A file can leave
that cache at any time and is read again, but a tree without one file is wrong. So the tree is always
complete: it has no age and no limit. It is filled at start by the comparison of the disk with the index
(3.1), and each write updates it.

### While `ob` still runs

`ob` and our sync work in `/vault` in parallel until the last device has moved, so the memory cannot be
trusted for long. Until then:

- **A file stays in memory for 1 second,** counted from the moment it was read from the disk or
  written, not from the last use. Otherwise a file that is read all the time would never be refreshed.
- **A write always reads the current file from the disk first,** never from memory, so it cannot put an
  old copy over a change by `ob`. A gap of some milliseconds stays, the same as today.
- **A reader can get the old text with the new time of a file,** when the file was read less than a second
  before `ob` changed it. Then the Telegram post sync misses that edit until the next one. Accepted by the
  owner: it is rare, and it ends with `ob`.
- **A scan every 5 seconds** compares size and `mtime` of all files with the index, to find the changes by
  `ob` and send them to the moved devices. It reads only changed files. A file watcher is not enough:
  it misses changes of files that the service has replaced (see `watchVaultForNoteChanges.ts`).
- **The history saves each version when it appears,** not when it is replaced: `ob` replaces a file
  without asking us, and then the old text would be gone. It costs one more copy of the vault (70 MB).
- **`ob` sees the changes of the moved devices** as local edits and uploads them, as it does now with the
  edits by the MCP tools.

When `ob` is removed, the scan goes too, a write may use the memory, and the time becomes one day. The
time is one setting, so going back is a small change.

### Sync server

1. **The files on disk are the truth; the index describes them.** Each path has a row: SHA-256, size,
   times, deleted or not, and a version from one growing counter.
2. **A write must name the version it replaces.** If that is not the latest version, the server
   answers `409` and changes nothing. So the server never merges.
3. **Every replaced or deleted version is kept for 90 days, up to 3 GB.** Over the limit, the oldest
   versions go first. Of a file over 10 MB only the last replaced version is kept, so one large
   file cannot push out the history of all notes.
4. `/sync-state` is a separate volume, outside the vault, so it is never synced.

### Protocol

Plain HTTP requests, versioned by the path `/sync/v1/`:

| Request | Purpose |
| --- | --- |
| `GET /changes?since=<version>` | Changes after a version. With nothing new, it waits up to 25 s (long polling), so a change arrives almost at once |
| `GET /blobs/<hash>` | File contents |
| `PUT /files`, `DELETE /files` | Write or delete with the replaced version, and the result of a merge if there was one |
| `GET /history`, `POST /restore` | Old versions of a file, and deleted files |

Long polling instead of a WebSocket: it works through Obsidian's `requestUrl` on every platform,
keeps the token in a header, and needs no reconnect protocol.

A move is a delete plus a create with a known hash, so the contents are not uploaded again.

**File size has no limit** on the server: uploads and downloads are streams. A phone still holds a
whole file in memory while it syncs, so a file of some hundred MB can fail there. The owner accepts
this: the alert for files over 10 MB is enough. The MCP tools keep their 25 MB limit.

### Client, in the plugin

- The sync engine has no Obsidian imports: files, network, clock and storage are passed in. It
  lives in senaev-utils, so tests can run several devices and a server in memory.
- It keeps the last synced version of each file on the device: it is the base of the merge.
- On `409` it downloads the new version, merges by the table above, and sends the result again.
- A download is written only if the local file did not change meanwhile (`Vault.process` for notes).
- A status bar item and a settings tab: state, last sync, pending files, errors, "Sync now", pause.
- A command "Open sync log": a tab that shows in real time what the sync does on this device.
  - Each line has the time, the path and the action: uploaded, downloaded, deleted, merged (with the number
    of dropped pieces), another conflict and its rule, a repeat after `409`, connection lost or back, an error.
  - The lines never contain the text of a note or the token.
  - The engine reports each action through a callback, and the plugin shows it.
  - The last 1,000 lines stay on the device, outside the vault, so they survive a restart and never sync.
- `.obsidian/` syncs with the same exclusions as today (`workspace.json`, `workspace-mobile.json`,
  `node_modules`), plus **the plugin's own folder**: BRAT updates it. Otherwise one bad build would
  reach every device through the sync that it broke.
- As with Obsidian Sync, nothing syncs while the app is closed or suspended on a phone.

The plugin rule "No network calls" in `obsidian-personal-tools/AGENTS.md` changes to "only to the
sync server".

### Access

- One token for all devices, random, 32 bytes, in Vault. After a lost phone, replace it in Vault and
  enter the new one on the other devices.
- Each device also sends its name, set in the plugin. It is for the logs and the history only, not a
  proof of identity.
- On the device the token is in Obsidian's `SecretStorage`, never in `data.json`: that file is in the
  vault and is synced.
- The token gives read and write access to the whole vault from the internet. So: a constant-time
  check, a limit on failed attempts, a Telegram alert on them, and no file contents or tokens in logs.
- `obsidian-sync` adds Traefik to its allowed callers for the `/sync/v1/` scope only. The other
  routes stay closed to it.

### Protection from mass loss

The worst failure is an empty or wrong folder that looks like "everything was deleted":

- `hostPath` becomes `type: Directory`. Today it is `DirectoryOrCreate`, which silently creates an
  empty vault.
- The state has a random ID. When it changes, clients compare all files by hash and delete nothing.
- More than 50 deletions or 10% of the files at once stop the sync on that side until the owner confirms.

### Statistics

New metrics on the existing `/metrics`, and new rows in the existing **Obsidian Vault** dashboard. File
paths go to the logs, not to metric labels.

| Row | Panels |
| --- | --- |
| Cache | Files and bytes in memory, share of reads served from memory, files that left memory (age or limit) |
| Reads and writes | Count and bytes by source (sync, MCP, Telegram, reminders, public files), from memory or disk, skipped writes without changes, disk time |
| Sync | Uploads, downloads and deletes by device; last contact of each device; time from a change to its delivery |
| Conflicts | Rejected writes (`409`), merges by result (clean, with dropped pieces), dropped pieces, other conflicts by rule |
| History | Versions, bytes of the 3 GB, versions removed by age or by limit |
| Problems | Failed logins, errors, stops by the mass deletion rule |

Alerts to Telegram: a file over 10 MB, failed logins, a stop by the mass deletion rule, repeated sync
errors. A merge with dropped pieces has a log and a metric, but no alert.

The alert `obsidian-vault-file-too-large` exists with a limit of 4.5 MB, because Obsidian Sync rejects
files over 5 MB. It changes to 10 MB (with `OVERSIZE_THRESHOLD_BYTES` in `vaultInventory.ts`) only when
`ob` is removed: until then, a 6 MB file would silently not reach the old devices.

## Plan

Each line with a number like 1.2 is one pull request, small enough to review. Each leaves the current
sync working. A stage starts when the one before it works in production.

**Stage 1. Vault store.** The behavior does not change.

- [x] 1.1 The store module: read, write, create, move, delete, list, change events, and the metrics of
  reads and writes. Not used yet.
- [x] 1.2 The MCP tools that read use it.
- [x] 1.3 The MCP tools that write use it, SQLite included.
- [x] 1.4 Everything else uses it:
  - [x] 1.4a Reminders, job search, diary tracking items.
  - [x] 1.4b Short links, public files, the file counts in the metrics. Not `public-static`: the library
    that serves it reads the disk itself.
  - [x] 1.4c Milestones and Telegram post sync. The ESLint rule is turned on.
- [x] 1.5 The memory cache with a time of 1 second, its metrics, and the dashboard rows for the cache and
  for reads and writes.

**Stage 2. Sync engine** in senaev-utils. Not used yet.

- [x] 2.1 The merge rules, with a test for each case of the table.
- [ ] 2.2 The client engine. It reports each action, for the sync log:
  - [x] 2.2a The types: what the engine gets from the device and from the server, and the actions.
  - [ ] 2.2b A server in memory, for tests only.
  - [ ] 2.2c Upload and download without conflicts, deletes included.
  - [ ] 2.2d Conflicts by the merge rules, and the repeat after `409`.
  - [ ] 2.2e Moves without a second upload of the contents, and lost connections.
  - [ ] 2.2f Random tests of several devices in memory: after any order of edits, moves, deletes and
    lost connections, all are equal and every dropped piece is reported.

**Stage 3. Sync server,** reachable only inside the container.

- [ ] 3.1 The index, the comparison with the disk at start, and the scan every 5 seconds.
- [ ] 3.2 The history, with its limits. It also keeps the local text of every merge.
- [ ] 3.3 The protocol.
- [ ] 3.4 Protection from mass loss, metrics, dashboard rows and alerts.

**Stage 4. Plugin client.**

- [ ] 4.1 The engine in the plugin, for notes and attachments. Tested on a separate test vault with a
  local server:
  - [ ] 4.1a The engine, with the settings and the status.
  - [ ] 4.1b The command "Open sync log".
- [ ] 4.2 `.obsidian/`.
- [ ] 4.3 The public route and the token. The owner adds the token to Vault.

**Stage 5. Move the devices one by one.** These steps are not pull requests. No device ever runs both
syncs. Rollback for each: pause ours, reconnect Obsidian Sync.

- [ ] 5.1 The first Android device: check that BRAT is installed, move it, use it for some days.
- [ ] 5.2 The Mac: the same, and **check the Git backup, which runs there.** Before the move, note the
  last commit. After it, change a note on Android and check that the next backup contains it, and that
  the backup has no mass deletions.
- [ ] 5.3 The other devices.

**Stage 6. History and restore** in the plugin.

- [ ] 6.1 The list of versions and deleted files, and the restore.

**Stage 7. Remove Obsidian Sync,** after two weeks without problems on all devices.

- [ ] 7.1 Remove `ob`, `OBSIDIAN_AUTH_TOKEN` and `OBSIDIAN_VAULT_NAME`. Raise the file size alert to 10 MB.
- [ ] 7.2 Raise the memory time to one day, let writes use the memory, and remove the 5-second scan.
- [ ] 7.3 Keep the file tree in memory, and use it for lists, `stat` and the file counts.
- [ ] 7.4 The owner cancels the subscription (not a pull request).

## Risks

- **An old copy in memory** would be served and then written over a newer file. So while `ob` runs, a
  file stays in memory for 1 second and a write never trusts the memory. One day starts only in 7.2.
- **Two syncs write to `/vault` during stage 5.** A mass deletion by one would reach the devices of the
  other, so the mass deletion rule and the history are ready before the first device moves.
- **Turning Obsidian Sync off on one device may turn it off on the others,** because
  `core-plugins.json` is synced. Disconnect the remote vault on the device instead of disabling the
  core plugin, and check this on the test vault first.
- **File names differ between systems:** letter case, Unicode forms (NFC, NFD), and characters that
  Android forbids. The server rejects a new path that would collide with an existing one.
- **Changes in `.obsidian/` have no documented event** in the plugin API, so the client scans that
  folder at start and on a timer.
- **The Git backup runs on the Mac,** so it only has what the Mac received. It is checked in 5.2.
- **hetzner becomes the single point for sync.** When it is down, devices keep working offline and
  sync later.

## Verification

1. A note edited on the phone appears on the laptop within 5 seconds, and the other way round.
2. Two devices edit different paragraphs of a note offline: both edits are in the result.
3. Two devices edit the same line offline: the merge follows the table, a dropped piece appears in
   the logs and on the dashboard, and the local text is in the history.
4. A diary record from the MCP tool arrives while the note is open and being edited: nothing is lost.
5. An image, a canvas and a SQLite file sync with equal hashes.
6. After stage 7, a second read of a file does not read the disk, and a file not used for a day is not
   in memory.
7. After a restart right after a write, the write is on the disk.
8. A file over 10 MB syncs and raises the alert.
9. After the token is replaced, the old one stops working at once.
