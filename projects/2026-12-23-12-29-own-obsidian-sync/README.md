# 2026-12-23 — Own Obsidian sync

- [x] Replace Obsidian Sync with our own server in `obsidian-sync` and a client in the Senaev Personal Tools plugin.

**Status:** complete since 2027-01-01, see the [result](#result). All devices use our sync since 2026-12-31. `ob` is
removed, so the sections about the time while `ob` runs describe the past. Every case that the engine must handle is in
[2026-12-26-20-17-sync-scenarios.md](2026-12-26-20-17-sync-scenarios.md). The owner's answers are in [2026-12-23-12-29-questions.md](2026-12-23-12-29-questions.md).

**Start here:** [how the sync works](../../senaev-utils/src/obsidianSync/README.md), a short description next to the
code. It is kept up to date with every change of the design.

## Goal

Before this project the `obsidian-sync` container was one more client of the paid Obsidian Sync service: it ran
the `ob` CLI (`obsidian-headless`). We want to own the whole path:

- The `obsidian-sync` container is the only control plane. It holds the vault.
- Every device syncs with it through the Senaev Personal Tools plugin, with a token from Vault.
- Conflicts are resolved the way they are today, except that they keep more: no added or
  changed text of a note is lost, and of a file that cannot be merged both versions stay.
- The vault is memory-first: a file stays in memory for one day after its last use.
- A Grafana dashboard shows the cache, the reads and writes, the sync and the conflicts.
- The MCP tools, the Telegram post sync, the reminders and the static files keep their behavior.

Not in scope: several vaults, several users, live co-editing, a backup and old versions of files (the
owner has a backup in a Git repository), end-to-end encryption (the container must read the notes; the current setup passes no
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

### How conflicts are resolved

Read from the code of `obsidian-headless` 0.0.14, the version published on npm now. The desktop and
mobile apps are closed and may differ. The package is `UNLICENSED`: we reimplement the behavior and
never copy its code.

The device that receives a server change while it has an unsynced change of its own decides:

| Case | Result today, and in our sync |
| --- | --- |
| The first sync of a device, and the server file is newer | The server version wins, whatever the type of the file. Otherwise the rules below apply, but Markdown is not merged: the local version stays. **In our sync:** the newer file wins, whatever its type |
| Markdown changed on both sides | Three-way merge with diff-match-patch: the diff from the last synced version to the local text is applied to the server text. A piece that no longer fits is dropped. If one side is empty, the other one wins. **In our sync:** another merge, see below |
| Markdown, no common version (created on both sides) | The server version wins if the local file is under 3 minutes old; otherwise the newer `mtime` wins. **In our sync:** merged like any other note |
| `.json` in `.obsidian/` | Merged by top-level key; the server value wins. If one side is not a JSON object, for example a list, the server version wins. The [Obsidian docs](https://obsidian.md/help/sync/troubleshoot) say the opposite: the local value wins. **In our sync:** compared by key with the last synced version, so changes of different keys both stay |
| Any other file (image, canvas, SQLite) | The local version stays and is uploaded, so the last upload wins. The docs call this "last modified wins". **In our sync:** plain text is merged like a note, and of any other file both versions stay, the local one as `… (Conflicted copy)` |
| Changed on one side, deleted on the other | The change wins and the file comes back |
| A local file, a folder on the server | The local file is renamed to `… (Conflicted copy)` |
| A local folder, a file on the server | Today the server file is rejected. In our sync it is saved as `… (Conflicted copy)`, so nothing is lost |

**Our merge of notes** is `diff3` by lines, then by words, and it keeps both lines when the same words changed.
The rules are in [the description of the sync](../../senaev-utils/src/obsidianSync/README.md#how-two-texts-are-merged).
Checked on 2026-12-28 with 20,000 random merges, where both sides edit the same or neighboring lines of a small
note. A word counts as lost when it was added on one side and is not a separate word in the result:

| Method | Merges with a lost word |
| --- | --- |
| diff-match-patch, as Obsidian Sync does | 20.1% |
| [reconcile-text](https://github.com/schmelczer/reconcile) 0.15.1, by words | 1.1% |
| `diff3` by lines, both lines kept (like `git merge-file --union`) | 0% |
| **`diff3` by lines, then by words, both lines kept** | **0%**, with fewer extra lines |

diff-match-patch also gives sentences that nobody wrote, and it reports no loss in such cases.

### Existing solutions

None fits as a whole, because the server must hold plain files that our own code reads and edits.

| Solution | Why not |
| --- | --- |
| [Self-hosted LiveSync](https://github.com/vrtmrz/obsidian-livesync) | The most mature one. Its [command-line program](https://github.com/vrtmrz/obsidian-livesync/tree/main/src/apps/cli) syncs a plain folder with CouchDB, so it could replace `ob`. But CouchDB would be the control plane, not the container, so the vault could not be memory-first; overlapping edits wait for the user; and the program skips hidden folders, `.obsidian` included |
| [avbel/obsidian-sync](https://github.com/avbel/obsidian-sync), [synch](https://github.com/hjinco/synch), [obsync](https://github.com/nanderLP/obsync) | The server stores only encrypted data, so the container could not read the vault |
| [khan990/self-hosted-obsidian-sync](https://github.com/khan990/self-hosted-obsidian-sync) | Plain contents, but in a database and blobs, not a vault folder. Skips `.obsidian`. A very young project |
| Syncthing, Git, Remotely Save | No merge like today's, and more manual work on phones |

So we write a small server and client, and reuse the parts that are hard to get right:

- [node-diff3](https://github.com/bhousel/node-diff3) (MIT) for the merge of notes, instead of
  `diff-match-patch-es`;
- `node:sqlite` and the atomic writes and file locks that `obsidian-sync` already has;
- the mTLS route from Traefik that `cluster-helper` already uses;
- BRAT and the pre-releases of the plugin for testing on devices.

## Design

The approach is **state-based three-way synchronization with a central server**. For each path the
client compares three states: the local one, the one on the server, and the last synced one, which it
stores itself. The last synced state shows which side changed, and it is the base of a merge. The parts
are well known:

- the three states: [a simple synchronization algorithm](https://unterwaditzer.net/2016/sync-algorithm.html),
  [Dropbox](https://dropbox.tech/infrastructure/rewriting-the-heart-of-our-sync-engine),
  [Unison](https://www.cis.upenn.edu/~bcpierce/papers/unisonspec.pdf);
- the changes since a known point: [WebDAV Sync, RFC 6578](https://www.rfc-editor.org/rfc/rfc6578);
- a write that names what it replaces: `If-Match` in [HTTP, RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html);
- random tests of the whole: [Dropbox](https://dropbox.tech/infrastructure/-testing-our-new-sync-engine).

```
Obsidian + Senaev Personal Tools (each device)
        │ HTTPS, shared bearer token
        ▼
Traefik (hetzner), existing host api.senaev.com, only /obsidian-sync/
        │ mTLS, the existing port 8443
        ▼
obsidian-sync
   sync API ─┐
   MCP tools ├─► vault store ──► /vault        plain files: the truth
   Telegram, │   (memory cache)  /sync-state   index (SQLite)
   reminders ┘
```

### Vault store: the only controller of the files

Today each feature reads and writes files itself, in about 20 places. They all move to one module, the
vault store, which becomes the only code of the service that reads and writes `/vault`. The other
writer, `ob`, stays until the last device has moved; see [below](#while-ob-still-runs). When it is gone,
the memory is always right, and a file in memory is used without looking at the disk.

- An ESLint rule forbids file access elsewhere in the service, with a list of exceptions.
- One process: the Deployment has one replica with `strategy: Recreate`, so two never run together.
- The store itself updates the sync index with each write, under the same lock, for every feature and device. A feature
  knows nothing about the index. A created or changed file goes to the disk first, then to the index; a deletion goes to
  the index first.
- The store tells the Telegram post sync about each change that goes through it.
- [Reading locks the file too](#locks-for-reading-inside-the-store): it stops writes, but not other reads.
- At start, with an empty memory, the store [compares the disk with the index](#the-disk-is-compared-with-the-index). After `ob` is gone,
  nobody edits `/vault` by hand on the node while the service runs: such an edit is not seen until the
  next check and can be overwritten. Use a device or the MCP tools.

### Locks for reading, inside the store

Done in step 7.2, decided by the owner: a read locks the file too, with the same mechanism as a
write. This is simpler than a comparison of the file before and after each read, which is
[only for the time of `ob`](#while-ob-still-runs) and is deleted then.

- **The lock of a read is shared:** any number of reads of one file run together, and they stop only writes. The lock of
  a write is exclusive: nobody else reads or writes the file.
- A read waits for a write of the same file, and a write waits for the reads that already run. All of them take
  milliseconds. A second write still fails with `conflict` at once, as now.
- The lock covers the disk and the memory together. Without it, a read could take the old text from the disk, a write
  could save the new text to both, and then the read would put the old text into the memory over the new one.
- A file in the memory is returned without waiting.
- A download in parts takes the lock for each part, not for the whole download. The hash shows if the file changed
  between two parts, and then the download starts again, as now.

It could not start earlier: `ob` was another program and did not take our locks.

### Memory cache, inside the store

Works this way since step 7.3b. [While `ob` ran](#while-ob-still-runs), the rules were stricter.

1. **Read:** if the file is in memory, return it. Otherwise read the disk, keep it, return it.
2. **Write:** compare with the current contents, as in a read. If nothing changed, do not write.
   Otherwise write the disk first (atomically), then the memory, and only then answer. So a crash
   never loses a write that was confirmed.
3. **A file leaves memory one day after its last read or write.** Each use restarts the day. A
   restart of the container empties the cache, and it fills again on use. A file leaves it at once when the
   [check of the disk](#the-disk-is-compared-with-the-index) finds a difference in it.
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
complete: it has no age and no limit. It is made from the index, which already has every synced file: each write
updates the index, and the check of the disk corrects it. After a change of the index the tree is made again, in
about 15 ms. So there is no second copy that could differ from the index.

### While `ob` still runs

Not valid any more, kept as the reason for the steps 7.1–7.3.

`ob` and our sync work in `/vault` in parallel until the last device has moved, so the memory cannot be
trusted for long. Until then:

- **A file stays in memory for 1 second,** counted from the moment it was read from the disk or
  written, not from the last use. Otherwise a file that is read all the time would never be refreshed.
- **A write always reads the current file from the disk first,** never from memory, so it cannot put an
  old copy over a change by `ob`. A gap of some milliseconds stays, the same as today.
- **A reader can get the old text with the new time of a file,** when the file was read less than a second
  before `ob` changed it. Then the Telegram post sync misses that edit until the next one. Accepted by the
  owner: it is rare, and it ends with `ob`.
- **`ob` writes into the file itself,** not into a temporary file, so a reader can meet a half-written file. So the store
  compares the size and the times of the file before and after the reading, and reads it again when they changed. Only
  the reading in parts (downloads and the check of the disk) fails instead, and its caller starts again. This does not
  help when `ob` pauses in the middle of a write; the next scan finds the final contents.
- **A scan every 5 seconds** compares size and `mtime` of all files with the index, to find the changes by
  `ob` and send them to the moved devices. It reads only changed files. A file watcher is not enough:
  it misses changes of files that the service has replaced (see `watchVaultForNoteChanges.ts`).
- **`ob` sees the changes of the moved devices** as local edits and uploads them, as it does now with the
  edits by the MCP tools.

When `ob` is removed, the scan goes too, [locks](#locks-for-reading-inside-the-store) replace the comparison before and
after the reading, a write may use the memory, and the time becomes one day. The time is one setting, so going back is
a small change.

### Sync server

1. **The files on disk are the truth; the index describes them.** Each path has a row: SHA-256, size,
   times, deleted or not, and a version from one growing counter. Only the last change of a path is
   kept, not old versions of files. A deleted path keeps its row forever, so an offline device learns about it.
2. **The index has a random state ID.** Versions can be compared only within one state ID.
3. **A write must name the state ID and the version it replaces.** If they are not the latest ones, the
   server answers `409` and changes nothing. So the server never merges.
4. **A deletion is written to the index first, then the file is removed.** So a file that is in the index
   and not on the disk was lost, not deleted.
5. `/sync-state` is a separate volume, outside the vault, so it is never synced.

### The disk is compared with the index

After `ob` is gone, only the store writes to `/vault`, so every difference is an incident. The contents are
compared by hash:

- all files at start and once an hour: it takes 10–15 seconds on hetzner;
- one file each time it is read from the disk. When it differs or is missing, the check of all files starts at once
  and handles the difference.

| Difference | What the server does |
| --- | --- |
| A file is missing | Removes its row and takes a new state ID. So the devices compare everything, and one that has the file uploads it |
| The hash or the modification time is different | Keeps the file on the disk and accepts it as a new change |
| A file is not in the index | Accepts it as a new file |

- Each difference is one line in the console: the path, the problem, the expected and the actual hash, the
  expected and the actual modification time, and the action. Never the contents.
- Differences raise one Telegram alert with their number and no paths. The server does not remember which files were
  lost, so the alert does not wait until they are back. Their paths are in the log.
- A write by the store itself is not a difference: before the check reports a file, it locks the path and
  compares again.
- An error while reading the disk is not a missing file: the check stops and changes nothing.
- A file at a deleted path is always accepted as a new one, also when the service stopped between the two steps of the
  deletion. So a deletion can be undone by a crash, but a file that the user restored is never deleted.

### Protocol

Plain HTTP requests under the path `/obsidian-sync/`, which has no version:

| Request | Purpose |
| --- | --- |
| `GET /changes?stateId=<id>&since=<version>` | The last change of each path after a version. Without parameters, or with another state ID: every path |
| `GET /wait-for-next-change?stateId=<id>&since=<version>` | Wait until there is a change after a version, 25 s at most (long polling), so a change arrives almost at once. The answer has no changes: the device then asks for them |
| `GET /files?hash=<hash>` | The contents of the file with this hash |
| `PUT /files?path=<path>&stateId=<id>&replacedVersion=<version>&createdAt=<ms>&modifiedAt=<ms>` | Save a file. The contents are the body |
| `PUT /folders?path=<path>&stateId=<id>&replacedVersion=<version>` | Create a folder |
| `DELETE /files?path=<path>&stateId=<id>&replacedVersion=<version>` | Delete a file or an empty folder: the server knows which of them is at the path |

Each request also has `device=<name>` in the query, for the logs. It is not a header, because a header cannot have
letters such as Cyrillic.

Long polling instead of a WebSocket: it keeps the token in a header and needs no reconnect protocol.

The plugin sends the requests with `fetch` and not with Obsidian's `requestUrl`, which cannot cancel a request.

A move is a delete plus a create, and the contents are sent again. Not sending them would be only an optimization,
so the owner skipped it for now.

Obsidian is a web page inside an app, so the server allows requests from its addresses (CORS): `app://obsidian.md` on a
computer and `http://localhost` on Android. This is not a protection, because other programs can send any address.

**File size has no limit.** A download is not a stream: the server reads the whole file and compares its hash before it
sends anything, so a device never gets other contents than it asked for. A phone also holds a whole file in memory
while it syncs, so a file of some hundred MB can fail there. The owner accepts this: the alert for files over 10 MB is
enough. The MCP tools keep their 25 MB limit.

When the file has changed since the device got the list, the server answers `409`, or `404` when no file has this hash
now. The device asks for the changes again and does not compare hashes itself.

When a file is the result of a conflict, its `PUT` also has `conflict=<JSON of SyncConflictReport>`. The server logs it
only after it has saved the file, so a repeated upload does not log it twice. The report also has the hash of the server
version, because the path can already have something else on the server when the report arrives.

A saved file has the modification time of the device also on the disk of the server. Otherwise the next check of the
disk would take it for a change by another program. The disk cannot save another creation time, so only the index has it.

A write gets `409` with `{ "result": "outdated" }` when the device has not seen the last version. It also gets `409`,
with an error, when the disk has a change that the index does not know yet, for example by `ob`. The quick check
finds that change within 5 seconds, and the next sync of the device gets it.

The server never deletes a folder with something in it. If the index knows a file or a folder inside, the device has
not seen it yet, so the answer is `outdated`. If only the disk has it, for example a file that does not sync, the answer
is `409` with an error, and the folder stays.

### Client, in the plugin

- The sync engine has no Obsidian imports: files, network, clock and storage are passed in. It
  lives in senaev-utils, so tests can run several devices and a server in memory.
- It keeps the last synced state of each path on the device: the version, the hash and the times, and for a note,
  a plain text and a settings file also the text (about 9 MB for the vault), the base of its merge.
- This state and the last handled change are in IndexedDB: it is built into Obsidian on every platform, and one
  record changes without rewriting the others. SQLite would have to be shipped in the plugin. Everything except
  the texts is loaded into memory at start; a text is read only for a merge.
- It reads and hashes only files whose modification time differs from the last synced one. An edit that keeps
  the old time is missed.
- It saves the last handled change only after all changes up to it are handled. After a crash it asks for
  them again, and what is already equal is skipped.
- On `409` it downloads the new version, merges by the table above, and sends the result again.
- A download is written only if the local file did not change meanwhile (`Vault.process` for notes). Text that the user
  has typed in an open note but Obsidian has not saved yet is not lost: Obsidian merges it with the new contents itself.
- A file or a folder that another device deleted goes to the trash that is chosen in the settings of Obsidian.
- A status bar item and a settings tab: state, last sync, pending files, errors, "Sync now", pause.
- A command "Open sync log": a window that shows in real time what the sync does on this device.
  - Each line has the time, the path and the action: uploaded, downloaded, already the same, deleted, merged, another
    conflict and its rule, a repeat after `409`, connection lost or back, an error.
  - The lines never contain the text of a note or the token.
  - The engine reports each action through a callback, and the plugin shows it.
  - The last 1,000 lines are only in memory, so the log starts again with Obsidian.
- In `.obsidian/`, only the same files sync as in Obsidian Sync:
  - `*.json` directly in it, except `workspace.json` and `workspace-mobile.json`;
  - `theme.css` and `manifest.json` of a theme, and `*.css` in `snippets/`;
  - `manifest.json`, `main.js`, `styles.css` and `data.json` of a plugin.
- Two differences from Obsidian Sync: `node_modules` does not sync anywhere, and **the plugin's own
  folder** in `.obsidian/plugins/` does not sync, because BRAT updates it. Otherwise one bad build would
  reach every device through the sync that it broke.
- As with Obsidian Sync, nothing syncs while the app is closed or suspended on a phone.

The plugin rule "No network calls" in `obsidian-personal-tools/AGENTS.md` changes to "only to the
sync server".

### Access

- One token for all devices, random, 32 bytes, in Vault. After a lost phone, replace it in Vault and
  enter the new one on the other devices.
- Each device also sends its name, `mac` or `android`. It is for the logs only, not a proof of
  identity.
- On the device the token is in the keychain of Obsidian (`SecretStorage`), never in `data.json`: that file is in the
  vault and is synced. The owner adds it there by hand, once per device. The keychain is separate for each vault.
- The token is the only thing to set: the sync is on in a vault that has it. The address of the server is in the code.
- The token gives read and write access to the whole vault from the internet. So: a constant-time
  check, a Telegram alert on failed attempts, and no file contents or tokens in logs.
- `obsidian-sync` adds Traefik to its allowed callers for the `/obsidian-sync/` scope only. The other
  routes stay closed to it.

### After a new state ID

The server takes a new state ID when it starts with an empty index and when it finds that files were lost.
A device that knows another state ID gets every path and compares all of them:

- **A path that the server does not know is not a deletion.** The device uploads its file. Only a path that
  the server lists as deleted is a deletion.
- **A path that only the server has comes to the device,** also when the device deleted it while offline.
- **The server has the last synced version, and the file changed here:** the edit is uploaded as usual.
- **Any other two different files:** a conflict, merged without the last synced version, because the server can
  have an older one from another old device. Lines can stay twice, but no text is lost.

There is no limit on the number of deletions: a real deletion of a large folder looks the same.

### Logs of the server

Required by the owner: the logs show everything that happens in the sync, with file names and without file contents.
Each event is one line with the path, the version, the size, and the name of the device or another source:

| Event | What the line also has |
| --- | --- |
| A device sends a file, a folder or a deletion, and the server accepts it | The replaced version and the new one |
| The server rejects it | The reason: a newer version, another state ID, a name that is not allowed, a failed login |
| A file changes on the server: MCP tools, Telegram, reminders, or `ob` while it runs | Created, changed or deleted |
| A device gets the list of changes | One line for each path in it |
| A device downloads a file | |
| A conflict that a device resolved | See [the specification](../../senaev-utils/src/obsidianSync/README.md#when-something-is-kept-twice) |
| The disk differs from the index, or the server takes a new state ID | The hashes and the times |
| An error | The message |

A request that waits for changes and ends without any is not logged: it repeats every 25 seconds on each device. The
same actions on the side of the device are in its own sync log ("Open sync log").

### Statistics

New metrics on the existing `/metrics`, and new rows in the existing **Obsidian Vault** dashboard. File
paths go to the logs, not to metric labels.

| Row | Panels |
| --- | --- |
| Cache | Files and bytes in memory, share of reads served from memory, files that left memory (age or limit) |
| Reads and writes | Count and bytes by source (sync, MCP, Telegram, reminders, public files), from memory or disk, skipped writes without changes, disk time |
| Sync | Uploads, downloads and deletes by device; last contact of each device; time from the last edit of a file to its download by another device |
| Conflicts | Rejected writes (`409`), merges, merges that kept both lines, other conflicts by rule |
| Problems | Failed logins, errors, differences between the disk and the index by kind |

Alerts to Telegram: a file over 10 MB, failed logins, repeated sync errors, and, after `ob` is gone, a
difference between the disk and the index. Also a conflict that
[kept something twice](../../senaev-utils/src/obsidianSync/README.md#when-something-is-kept-twice), from the first
moved device on, also while `ob` runs: it comes from our own merge. Any other merge has a log and a metric, but no
alert. One more alert comes when the disk checks fail for 10 minutes, because then the devices do not get the changes
that `ob` writes.

The alert `obsidian-vault-file-too-large` has a limit of 10 MB, the same as `OVERSIZE_THRESHOLD_BYTES` in
`vaultInventory.ts`. While `ob` ran, it was 4.5 MB, because Obsidian Sync rejects files over 5 MB.

The alert `obsidian-vault-forbidden-name` comes for a file or a folder with a name that Android or Windows cannot
save. The server still accepts such a file from a device: a refusal would leave the note on that device only.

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
- [x] 2.1b The new merge of notes, instead of diff-match-patch and the 3-minute rule. In the types, a report of what
  was kept twice replaces the dropped pieces.
- [x] 2.1c The merge of settings by key with the last synced version, plain text merged like notes, and a
  conflicted copy for any other file.
- [x] 2.2 The client engine. It reports each action, for the sync log. Each step adds the tests of its
  [scenarios](2026-12-26-20-17-sync-scenarios.md):
  - [x] 2.2a The types: what the engine gets from the device and from the server, and the actions.
  - [x] 2.2b A server in memory, for tests only. It can lose files or everything.
  - [x] 2.2c Changes on one side, folders and deletions included (A, F).
  - [x] 2.2d Conflicts by the merge rules, the first sync, and the repeat after `409` (B, C).
  - [x] 2.2e A new state ID after a loss on the server (D).
  - [x] 2.2f Moves and interrupted work, in two parts:
    - [x] Moves, also when only the letter case of a name changes (E).
    - [x] Lost connections, crashes and edits during a sync (G).
  - [x] 2.2g Random tests of several devices in memory: after any order of edits, moves, deletes, lost
    connections and losses on the server, all are equal and no added or changed text is lost.

**Stage 3. Sync server,** reachable only inside the container.

- [x] 3.1 The index and the disk (H):
  - [x] 3.1a The index in SQLite: versions, the state ID, deleted paths. Not used yet.
  - [x] 3.1b The comparison of the disk with the index, with its logs. Not used yet.
  - [x] 3.1c The check of the whole disk: full, or quick for the time while `ob` runs. Not used yet.
  - [x] 3.1d The service uses it: the volume for the index, the full check at start and the quick one every 5 seconds,
    which also finds the writes by the MCP tools, Telegram and reminders.
- [x] 3.2 The changes and the protocol, with a [log line](#logs-of-the-server) for each event:
  - [x] 3.2a The vault store updates the index with each write, for every feature of the service.
  - [x] 3.2b The vault store reads a file again when it changed during the reading.
  - [x] 3.2c A device receives. The requests are not registered in the service before 4.3:
    - [x] The list of changes.
    - [x] The contents of a file.
  - [x] 3.2d A device sends its changes, and the server rejects outdated ones:
    - [x] Files.
    - [x] Folders and deletions.
    - [x] The reports about conflicts, in the log. Their alert is a part of 3.3.
- [x] 3.3 Metrics, dashboard rows and alerts. Failed logins come with the token in 4.3:
  - [x] 3.3a The metrics of the requests, the conflicts and the disk checks.
  - [x] 3.3b The dashboard rows and the alerts.

**Stage 4. Plugin client.**

- [x] 4.1 The engine in the plugin, for notes and attachments. The first test in the real Obsidian comes after 4.3,
  because the plugin knows only the real server:
  - [x] 4.1a The engine, with the status:
    - [x] The HTTP client of the server, tested with the real routes. Not used yet.
    - [x] The sync state in IndexedDB. Not used yet.
    - [x] The files and folders of the vault. Not used yet.
    - [x] The loop that decides when to sync, and the time limits of the requests. Not used yet.
    - [x] The server allows requests from the pages of Obsidian (CORS).
    - [x] The sync runs in the plugin, with the status, in a vault that has the token.
  - [x] 4.1b The command "Open sync log":
    - [x] The window with the lines since the start of Obsidian.
    - [x] The status shows how many files are left.
    - [x] A line when everything is synced.
  - [x] 4.1c Names that Android forbids: the server checks all names, with an alert. The plugin does not skip them.
  - [x] 4.1d A device downloads five files at once, for a faster first sync.
- [x] 4.2 `.obsidian/`:
  - [x] 4.2a On the first sync of a device, the settings of the server win.
  - [x] 4.2b The plugin can read and write the files in this folder, which Obsidian does not list as files of the
    vault.
  - [x] 4.2c The plugin syncs them. Each device starts with a new sync state, because it skipped these changes before,
    but counted them as handled.
- [x] 4.3 The public route and the token.
  - [x] 4.3a The server checks the token, with a metric and an alert. The requests are still not registered in the
    service.
  - [x] 4.3b The owner adds the token to Vault as `OBSIDIAN_SYNC_TOKEN`, before the merge: the service does not start
    without it. The service registers the requests, and Traefik forwards `api.senaev.com/obsidian-sync/` to it.
  - 4.3c A limit on failed attempts is dropped (decided by the owner on 2026-12-31): the token is random, so it cannot
    be guessed, and the limit could also stop the own devices.

**Stage 5. Move the devices one by one.** These steps are not pull requests. No device ever runs both
syncs. Rollback for each: pause ours, reconnect Obsidian Sync.

- [x] 5.1 The first Android device.
- [x] 5.2 The Mac:
  - [x] It uses our sync.
  - [x] The Git backup, which runs there, works (checked by the owner).
- [x] 5.3 The other devices.
- [x] 5.4 `ob` syncs only the notes and attachments, not the settings.

Stage 6, old versions and their restore, is dropped (decided by the owner on 2026-12-26).

**Stage 7. Remove Obsidian Sync.** The owner decided on 2026-12-31 not to wait two weeks.

- [x] 7.1 Remove `ob`, `OBSIDIAN_AUTH_TOKEN` and `OBSIDIAN_VAULT_NAME`. Raise the file size alert to 10 MB.
- [x] 7.2 [Reading locks the file too](#locks-for-reading-inside-the-store), shared between readers, and the comparison of a file
  before and after the reading is deleted. Before 7.3: a wrong copy in the memory would then stay for a day.
- [x] 7.3 The memory and the checks of the disk without `ob`:
  - [x] 7.3a The check of the whole disk every hour, with its alert, instead of the scan every 5 seconds.
  - [x] 7.3b Files stay in memory for one day, and writes use the memory. A file with a difference leaves the memory.
  - [x] 7.3c The check of a file at each read from the disk (H8), with the same alert.
- [x] 7.4 [Keep the file tree in memory](#file-tree-in-memory-inside-the-store):
  - [x] 7.4a The tree, used for `stat` and the list of one folder.
  - [x] 7.4b Lists at any depth, the search by name and the file counts.
- [x] 7.5 The owner cancels the subscription (not a pull request).

## Risks

- **An old copy in memory** would be served and then written over a newer file. Only the service writes to `/vault`,
  so this needs an edit by hand on the node. The hourly check finds it and raises the alert, but a write before the check
  overwrites the edit.
- **Two syncs write to `/vault` during stage 5.** A mass deletion by one would reach the devices of the
  other. The way back is the Git backup. A restore from it is not tested in this project.
- **A deletion on a device is always trusted.** If a device loses files without the user, they are deleted
  everywhere. The client must not compare before Obsidian has loaded the whole vault, because until then the
  list of files is not complete.
- **An edit between two backups cannot be restored** after a wrong deletion. Accepted by the owner.
- **Damaged contents on the disk of the server reach the devices** as a normal change. It is logged and
  raises the alert, and the way back is the Git backup.
- **Turning Obsidian Sync off on one device may turn it off on the others,** because
  `core-plugins.json` is synced. Disconnect the remote vault on the device instead of disabling the
  core plugin, and check this on the test vault first.
- **File names differ between systems:** letter case, Unicode forms (NFC, NFD), and characters that
  Android forbids. The server rejects a new path from the MCP tools that would collide with an existing one. It accepts
  one from a device, because a device that renames `Note.md` to `note.md` saves the new name before it deletes the
  old one.
- **Two names that differ only in letter case can both stay on the server:** one device renames `Note.md` to
  `note.md`, and another one edits `Note.md` offline. A Mac or a phone can hold only one of them, so each device keeps
  its own until the user renames one. No text is lost, but nothing tells the user. Not solved yet.
- **Changes in `.obsidian/` have no documented event** in the plugin API, so the client scans that
  folder at start and at each sync, at least every 25 seconds.
- **Obsidian can keep old settings in memory** after the sync changed them, and save them again when the user changes a
  setting before a restart. The plugin does not warn about it.
- **There is no simple way back to Obsidian Sync** after 7.1: its copy of the vault gets no more changes. A device that
  connects to it again gets old notes and settings.
- **The Git backup runs on the Mac,** so it only has what the Mac received.
- **hetzner becomes the single point for sync.** When it is down, devices keep working offline and
  sync later.

## Verification

1. A note edited on the phone appears on the laptop within 5 seconds, and the other way round.
2. Two devices edit different paragraphs of a note offline: both edits are in the result.
3. Two devices edit the same words of a line offline: both lines are in the result, the merge is in the
   logs and on the dashboard, and an alert comes to Telegram.
4. A diary record from the MCP tool arrives while the note is open and being edited: nothing is lost.
5. An image, a canvas and a SQLite file sync with equal hashes.
6. After stage 7, a second read of a file does not read the disk, and a file not used for a day is not
   in memory.
7. After a restart right after a write, the write is on the disk.
8. A file over 10 MB syncs and raises the alert.
9. After the token is replaced, the old one stops working at once.

Checked in production on 2027-01-01:

| Point | Result |
| --- | --- |
| 1, 2 | Tested by the owner on the phone and the laptop |
| 3 | Tested by the owner. The merge is in the logs and in the metric `obsidian_sync_conflicts_total`, and the alert came |
| 4 | Not tested by hand. The tests of the engine cover edits during a sync |
| 5 | On its first sync, the phone received images, canvases and a compressed SQLite file, and sent none of them back, so it did not see them as different |
| 6 | The memory holds 3,996 files. The removal after one day is covered by a test, because the service did not run for a whole day without a deployment yet |
| 7 | No restart lost a write: the disk check after each start found no differences. A restart right after a write was not forced |
| 8 | Not tested: the largest file has 3.5 MB |
| 9 | Not tested: the token was not replaced yet. The service reads it only at start, and Reloader restarts the service after a change in Vault, so the old one works until then |

## Result

Obsidian Sync is replaced and its subscription is cancelled. The server holds the vault and answers from the memory,
and the devices sync through the plugin. After the last stage the code got simpler in seven steps, see the
[worklog](project-worklog.md).

Open points, none of them blocks the use:

- Points 4, 8 and 9 of the verification are not tested by hand.
- Traefik stops an upload after 60 seconds, but the plugin waits 10 minutes. So a large file on a slow connection can
  fail and is tried again.
- Two names that differ only in letter case can both stay on the server, see the [risks](#risks).
