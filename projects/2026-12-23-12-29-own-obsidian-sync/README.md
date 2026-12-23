# 2026-12-23 — Own Obsidian sync

- [ ] Replace Obsidian Sync with our own server in `obsidian-sync` and a client in the Senaev Personal Tools plugin.

**Status:** draft design, waiting for the owner's answers in
[2026-12-23-12-29-questions.md](2026-12-23-12-29-questions.md). No code yet.

## Goal

Today the `obsidian-sync` container is one more client of the paid Obsidian Sync service: it runs
the `ob` CLI (`obsidian-headless`). We want to own the whole path:

- The `obsidian-sync` container is the only control plane. It holds the vault and its history.
- Every device syncs with it through the Senaev Personal Tools plugin, with a token from Vault.
- Conflicts are resolved the way they are today.
- The MCP tools, the Telegram post sync, the reminders and the static files keep working on plain
  files in `/vault`, without changes.

Not in scope: several vaults, several users, live co-editing, end-to-end encryption (the
container must read the notes; the current setup passes no encryption password either).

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

The vault is small and conflicts are rare, so the design prefers simple and safe over fast.
Conflicts that a phone or a laptop merged itself are not in these numbers.

### How conflicts are resolved today

Read from the code of `obsidian-headless` 0.0.14, the version published on npm now. The desktop and
mobile apps are closed and may differ. The package is `UNLICENSED`: we reimplement the behavior and
never copy its code.

The device that receives a server change while it has an unsynced change of its own decides:

| Case | Result today |
| --- | --- |
| Markdown changed on both sides | Three-way merge with diff-match-patch: the diff from the last synced version to the local text is applied to the server text. **A piece that no longer fits is dropped without a message** |
| Markdown, no common version (created on both sides) | The server version wins if the local file is under 3 minutes old; otherwise the newer `mtime` wins |
| `.json` in `.obsidian/` | Merged by top-level key; the server value wins. The [Obsidian docs](https://obsidian.md/help/sync/troubleshoot) say the opposite: the local value wins |
| Any other file (image, canvas, SQLite) | The local version stays and is uploaded, so the last upload wins. The docs call this "last modified wins" |
| Changed on one side, deleted on the other | The change wins and the file comes back |
| A file on one side, a folder on the other | The local file is renamed to `… (Conflicted copy)` |

The 3-minute rule matters for us: two devices can both create today's daily note from the template.

### Existing solutions

None fits as a whole, because the server must hold plain files that our own code reads and edits.

| Solution | Why not |
| --- | --- |
| [Self-hosted LiveSync](https://github.com/vrtmrz/obsidian-livesync) | The most mature one. But the notes are chunks in CouchDB, so we would run CouchDB, its plugin and [livesync-bridge](https://github.com/vrtmrz/livesync-bridge), which calls itself unreleased and warns that its file watcher can miss changes |
| [avbel/obsidian-sync](https://github.com/avbel/obsidian-sync), [synch](https://github.com/hjinco/synch), [obsync](https://github.com/nanderLP/obsync) | The server stores only encrypted data, so the container could not read the vault |
| [khan990/self-hosted-obsidian-sync](https://github.com/khan990/self-hosted-obsidian-sync) | Plain contents, but in a database and blobs, not a vault folder. Skips `.obsidian`. A very young project |
| Syncthing, Git, Remotely Save | No merge like today's, and weak or no support on iOS |

So we write a small server and client, and reuse the parts that are hard to get right:

- `diff-match-patch-es` (Apache-2.0) for the same merge algorithm as today;
- `node:sqlite` and the atomic writes and file locks that `obsidian-sync` already has;
- the mTLS route from Traefik that `cluster-helper` already uses;
- BRAT and the pre-releases of the plugin for testing on devices.

## Design

```
Obsidian + Senaev Personal Tools (each device)
        │ HTTPS, bearer token of the device
        ▼
Traefik (hetzner), host sync.senaev.com, only /sync/v1/
        │ mTLS, the existing port 8443
        ▼
obsidian-sync ── /vault        plain files: the truth
        │     └─ /sync-state   index and history (SQLite) + old versions (blobs)
        └─ MCP tools, Telegram post sync, reminders: write to /vault as now
```

### Server

1. **The files on disk are the truth; the index describes them.** Each path has a row: SHA-256, size,
   times, deleted or not, and a version from one growing counter.
2. **A write must name the version it replaces.** The server first compares the file on disk with
   the index, so a change by an MCP tool gets its own version. If the named version is not the
   latest, it answers `409` and changes nothing. So the server never merges and never loses a change.
3. **Local writers are found by a file watcher, plus a full scan** at start and on a timer, because
   watchers miss events.
4. **Every replaced or deleted version is kept** as a blob named by its hash. This is the safety net
   for every rule in the table above.
5. `/sync-state` is a separate volume, outside the vault, so it is never synced.

### Protocol

Plain HTTP requests, versioned by the path `/sync/v1/`:

| Request | Purpose |
| --- | --- |
| `GET /changes?since=<version>` | Changes after a version. With nothing new, it waits up to 25 s (long polling), so a change arrives almost at once |
| `GET /blobs/<hash>` | File contents |
| `PUT /files`, `DELETE /files` | Write or delete with the replaced version |
| `GET /history`, `POST /restore` | Old versions of a file, and deleted files |

Long polling instead of a WebSocket: it works through Obsidian's `requestUrl` on every platform,
keeps the token in a header, and needs no reconnect protocol.

A move is a delete plus a create with a known hash, so the contents are not uploaded again.

### Client, in the plugin

- The sync engine has no Obsidian imports: files, network, clock and storage are passed in. It
  lives in senaev-utils, so tests can run several devices and a server in memory.
- It keeps the last synced version of each file on the device: it is the base of the merge.
- On `409` it downloads the new version, merges by the table above, and sends the result again.
- A download is written only if the local file did not change meanwhile (`Vault.process` for notes).
- A status bar item and a settings tab: state, last sync, pending files, errors, "Sync now", pause.
- `.obsidian/` syncs with the same exclusions as today (`workspace.json`, `workspace-mobile.json`,
  `node_modules`), plus **the plugin's own folder**: BRAT updates it. Otherwise one bad build would
  reach every device through the sync that it broke.
- As with Obsidian Sync, nothing syncs while the app is closed or suspended on a phone.

The plugin rule "No network calls" in `obsidian-personal-tools/AGENTS.md` changes to "only to the
sync server".

### Access

- One token per device, in Vault, as one secret that maps device names to random 32-byte tokens. A lost
  phone is revoked by removing its entry. The device name is in the history of each change.
- On the device the token is in Obsidian's `SecretStorage` (1.11.4+), never in `data.json`: that
  file is in the vault and is synced.
- A token gives read and write access to the whole vault from the internet. So: a constant-time
  check, a limit on failed attempts, a Telegram alert on them, and no file contents or tokens in logs.
- `obsidian-sync` adds Traefik to its allowed callers for the `/sync/v1/` scope only. The other
  routes stay closed to it.

### Protection from mass loss

The worst failure is an empty or wrong folder that looks like "everything was deleted":

- `hostPath` becomes `type: Directory`. Today it is `DirectoryOrCreate`, which silently creates an
  empty vault.
- The state has a random ID. When it changes, clients compare all files by hash and delete nothing.
- More than 50 deletions or 10% of the files at once stop the sync on that side until the owner confirms.

## Plan

Each step is one or more pull requests, and each leaves the current sync working.

1. [ ] **Decisions** — answers to the questions.
2. [ ] **Merge rules and engine** in senaev-utils, with random multi-device tests: after any order of
   edits, moves, deletes and lost connections, all devices are equal and every lost text is in the history.
3. [ ] **Server:** index, history, protocol, metrics and alerts. Not public yet.
4. [ ] **Backup** of the vault and its history to another node, with a tested restore.
5. [ ] **Public route and tokens.**
6. [ ] **Plugin client,** tested on a separate test vault with a local server.
7. [ ] **Move the devices one by one.** The container runs both syncs, so it connects the moved
   devices with the others. No device ever runs both. Rollback: pause ours, reconnect Obsidian Sync.
8. [ ] **History and restore** in the plugin.
9. [ ] **Remove `ob`,** `OBSIDIAN_AUTH_TOKEN` and `OBSIDIAN_VAULT_NAME`, after two weeks without
   problems on all devices. Then the owner cancels the subscription.

## Risks

- **Turning Obsidian Sync off on one device may turn it off on the others,** because
  `core-plugins.json` is synced. Disconnect the remote vault on the device instead of disabling the
  core plugin, and check this on the test vault first.
- **Not every local write takes the file lock.** `telegram-post-sync/updateNoteFrontmatter.ts` calls
  `replaceFileAtomically` directly. Check it in step 3.
- **File names differ between systems:** letter case, Unicode forms (NFC, NFD), characters forbidden on
  Android and Windows. The server rejects a new path that would collide with an existing one.
- **Changes in `.obsidian/` have no documented event** in the plugin API, so the client scans that
  folder at start and on a timer.
- **We lose the copy of the vault at Obsidian.** The repository has no backup of the vault, so step 4
  comes before the first device moves.
- **hetzner becomes the single point for sync.** When it is down, devices keep working offline and
  sync later.

## Verification

1. A note edited on the phone appears on the laptop within 5 seconds, and the other way round.
2. Two devices edit different paragraphs of a note offline: both edits are in the result.
3. Two devices edit the same line offline: the result follows the agreed rule, and both versions are
   in the history.
4. A diary record from the MCP tool arrives while the note is open and being edited: nothing is lost.
5. An image, a canvas and a SQLite file sync with equal hashes.
6. A removed token stops working at once.
7. The vault restored from the backup has the same hashes as the original.
