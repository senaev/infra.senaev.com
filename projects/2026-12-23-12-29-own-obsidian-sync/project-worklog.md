# Worklog

## 2027-01-01 21:30 — The project is complete

The owner tested edits, conflicts, the Telegram posts and the diary scores on the phone and the laptop: everything
works, and the alert about a conflict came. The message with the diary scores changes within 2 seconds. The server has
the same picture:

```
🔀 Conflict resolved by a device   device: mac
obsidian_sync_conflicts_total{device="mac",kept_twice="true",type="merged_texts"} 1
✅ Disk check done   durationMs: 36592
```

There were no crashes, no warnings about the sync and no differences on the disk. What is not tested by hand is in the
[verification](README.md#verification).

## 2027-01-01 17:40 — Seven simplifications after the last stage

The owner asked for a look at the whole implementation and approved seven changes:

- The plugin has no empty settings (#831).
- A kind of a disk difference has one name (#832).
- The store owns the index, so each write updates it (#834).
- There is one way to list the notes (#835).
- A change of a diary note is reported by the store at once, without polling (#836).
- The metrics of the vault are counted from the memory for each request, without a cache (#837).
- The disk check has its own part of the store, `VaultStoreForDiskCheck` (#839), and a file of a device is saved by the
  same code as every other file (#840).

`writeFromDevice` stays as a thin method, unlike in the plan: without it every feature would have to say in each write
that it has no device times.

The frontmatter and the links of the notes are in the memory too (#813, #815, #819, #820, #824), and the Telegram sync
works only on changes of the store (#825).

## 2027-01-01 — All lists come from the memory (7.4b)

Lists at any depth, the search of a file by name and the file counts use the tree too. Only the check of the disk still
lists the real files, with `listDisk`.

A list from the memory cannot meet a folder that it cannot read, so the tools have no `walkErrors` in their answers any
more. Such a folder fails the check of the disk, which has its own metric.

## 2027-01-01 — The file tree in memory (7.4a)

`stat` and the list of one folder do not read the disk any more. The agent changed one point of the plan: the tree is
made from the index, not filled by its own walk of the disk. The index already has the path, the size and the time of
every synced file, each write updates it, and the check of the disk corrects it. So the tree cannot differ from it.

Now `stat` and the list of one folder see only synced files. The features did not use others: the tools hide the
folders with a dot and `node_modules`. A file changed by hand on the node is seen with its new size and time after the
next check of the disk.

## 2027-01-01 — A file is checked at each read from the disk (7.3c)

When a feature reads a file from the disk and its contents are not the same as in the index, or the file is missing,
the check of all files starts at once instead of within an hour. The same when a write compares with the disk. A read
only notices the difference; the full check saves it, logs it and raises the alert. So there is one place that handles
differences, and other damaged files are found too.

A difference that is found while a full check already runs does not start another one.

## 2026-12-31 — Files stay in memory for one day (7.3b)

A file leaves the memory one day after its last use, not one second after it was read. A write compares with the memory
too, and reads the disk only when the file is not in memory. When the check of the disk finds a difference in a file,
the file leaves the memory.

So an edit by another program is overwritten if a write comes before the next check. The two tests that kept such an
edit in the middle of a move are deleted: only the service writes to the vault, and its writes wait for each other or
fail. The tests of edits at the same time now save the other edit through the store, as a device does.

## 2026-12-31 — The subscription is cancelled (7.5)

The owner stopped the renewal of the Obsidian Sync subscription, and removed the secrets of `ob` from Vault.

## 2026-12-31 22:15 — The disk is checked every hour, not every 5 seconds (7.3a)

7.3 is split into three parts. In the first one, the service reads all files at start and then every hour. After a
failed check it tries again in 5 seconds. A missing file is now always lost, never deleted, because the service saves a
deletion to the index first.

Every difference is an incident now, so it raises an alert. Before this change there were none since 17:06, when `ob`
stopped syncing the settings.

## 2026-12-31 21:40 — Reading locks the file too (7.2)

Reads of one file run together; a read and a write of it wait for each other. A second write still fails at once. The
comparison of a file before and after the reading is deleted.

A command that reads a file and then changes it, for example a new diary record, now waits for another write at its
first read. Before, it failed with `conflict`.

Two commands could wait for each other if both held a write lock and read the file of the other one. Only the check of
the disk reads other files under its lock, and only one check runs at a time, so this cannot happen. The rule is in the
comment of `withSharedFileRead`.

## 2026-12-31 21:25 — `ob` is removed without the two weeks of waiting (7.1)

Decided by the owner: stage 7 starts now, not after two weeks without problems. The service does not run `ob` any more,
and the alert for large files starts at 10 MB. From now on the copy in Obsidian Sync gets no changes, so the way back is
the Git backup.

The owner also checked the Git backup on the Mac, and tested notes in both directions. So stage 5 is finished.

## 2026-12-31 18:54 — All devices use our sync (stage 5)

The owner moved all devices on one day instead of some days apart. The logs of the server show no errors, deletions or
conflicts. The devices already had the same notes as the server. No note that a device changed after its move is seen
in the logs yet, and the Git backup on the Mac is not checked yet.

Found by the agent: moving all devices does not solve the problem with the settings. While `ob` runs, each of its
restarts would undo changed settings. So `ob` does not sync the settings any more (5.4). It still syncs the notes, so
going back to Obsidian Sync stays possible until stage 7.

## 2026-12-31 17:47 — No limit on failed attempts (4.3c)

The owner confirmed that a program generated the token randomly. So it cannot be guessed, and the limit proposed as
optional is dropped. The alert on failed attempts stays. Next: the first Android device moves (5.1).

## 2026-12-31 17:08 — Correction: a restart of `ob` undoes the changed settings

The deployment at 17:05 restarted `ob`. It did not send on the two settings files that the tablet had changed, as
expected at 16:47, but merged them with the version of Obsidian Sync. In such a merge that version wins, and nothing was
uploaded. So a setting changed through our sync is undone. The decision stays: change settings only on a device
that still uses Obsidian Sync.

## 2026-12-31 17:03 — No test of a restore from the Git backup

Decided by the owner: the Git backup is a separate mechanism, so this project does not test a restore from it before
the first device moves. This replaces the earlier decision to test it.

## 2026-12-31 16:53 — No message about a restart (4.2c)

Decided by the owner: the plugin does not ask for a restart when settings come from another device. The owner does not
plan to change settings. The message was written, but removed before the merge.

## 2026-12-31 16:47 — Changed settings reach Obsidian Sync only after a restart of `ob`

Found in the test of the owner: settings that a tablet with our sync changed did not reach a phone with Obsidian Sync.
The server got and saved them, but `ob` did not send them on. Its code shows why: on Linux it looks for changed
settings only when it starts. Notes are not affected, and settings from Obsidian Sync do reach the devices with our sync.

Decided by the owner: leave it, because `ob` goes away when all devices use our sync. Until then, change settings only
on a device that still uses Obsidian Sync. If both sides change the same file before `ob` restarts, the change from our
sync can be lost.

## 2026-12-31 15:49 — The plugin syncs the settings of Obsidian (4.2c)

The plugin now syncs the notes and `.obsidian/` together. A separate timer is not needed: a device looks at all files at
least every 25 seconds.

Chosen by the agent: when settings come from another device, a message asks for a restart, once after each start of
Obsidian. Obsidian can still use the old settings, and would save them again when the user changes one.

Not known yet: which settings Obsidian applies without a restart when our plugin writes them. The owner tests it in the
test vault.

## 2026-12-31 15:23 — Reading and writing the settings of Obsidian (4.2b)

Decided by the owner: at least the hotkeys, the plugins and their settings sync. The agent keeps the full list of the
plan, as in Obsidian Sync: also the main settings, the appearance, the themes and the snippets.

Chosen by the agent: what another device deleted in `.obsidian/` goes to the folder `.trash/` of the vault, and not to
the trash from the settings of Obsidian, which works only for the files that Obsidian lists. When a plugin or a theme is
deleted, its files that do not sync go there too. Otherwise the folder would stay and the sync would never finish.

## 2026-12-31 15:17 — On a first sync, the settings of the server win (4.2a)

The agent asked if `.obsidian/` must sync at all. Decided by the owner: yes, at least the hotkeys, the plugins and
their settings.

Found by the agent before this work: on the first sync of a device the newer file wins. A new vault has new default
settings, so they would replace the real ones, for example the list of plugins, on every device. Chosen by the agent:
in `.obsidian/` the server version always wins on a first sync. Files that only the device has are still uploaded.

## 2026-12-31 14:25 — Five downloads at once, and the log stays only in memory (4.1b, 4.1d)

Decided by the owner: the sync log does not survive a restart, the lines in memory are enough. The code that saved them
was written, but not merged.

A device now downloads five files at once, because the first sync of a new device is mostly downloads. Chosen by the
agent: everything else still goes one by one. The order matters for folders and deletions, and several uploads at once
would share a slow connection, so each of them could reach the limit of 60 seconds in Traefik.

## 2026-12-31 14:11 — The plugin does not skip forbidden names (4.1c)

Decided by the owner: the alert is enough, without additional logic for such names in the sync. The owner renames the
file after the alert. This replaces the plan to skip such files on Android; the code for it was written, but not merged.

Until the rename, the phone gets all other files, but tries this one again every 10 seconds and does not show "Synced".

Correction: a dot or a space at the end of a name is a problem of Windows, not of Android. The text of the alert now
says this.

## 2026-12-31 12:14 — The log says when everything is synced (4.1b)

Asked by the owner. The line comes after a sync that finished everything. Chosen by the agent: it is not repeated until
something else happens, because a sync also starts each time Obsidian is opened, and mostly finds nothing to do.

## 2026-12-31 12:13 — An alert for names that Android forbids (4.1c)

The first sync on Android stopped at one note with `"` in its name. All other files arrived, but the phone never
reached "Synced": every 11 seconds it asked for the whole list of changes and downloaded this note again. The server
logged about 22,000 lines a minute because of that. The error on the phone itself was not seen.

The owner approved a new name for the note, and the phone finished at once. No other name in the vault breaks the rules.

Decided by the owner: the server checks all names and sends an alert, as it does for files that are too big. The
plugin on Android will skip such files and show them. Also asked by the owner: a line in the sync log when everything
is synced.

Chosen by the agent:

- The rules: no `\ : * ? " < > |`, no control characters, no dot or space at the end. Obsidian also advises against
  emoji, but the notes with emoji arrived on the phone.
- The server still accepts such a file from a device, because a refusal would leave the note on that device only.

## 2026-12-31 11:50 — The status shows how much is left (4.1b)

The owner downloads the vault to a new test vault on Android and asked to see the progress. The status now shows how
many files are left to read, and then how many files and folders are left to sync.

The server got no requests from the phone for about a minute, and then for more than 5 minutes. The download continued
later without errors. The likely reason, not checked, is that Android stops Obsidian in the background.

## 2026-12-31 11:35 — The sync log in a window, after the first try on a phone (4.1b)

The owner tried the sync on Android and asked for a live log in a pop-up, as Obsidian Sync has. The command
"Open sync log" shows the status and the lines since the start of Obsidian, and can copy them.

The first try was by mistake in the main vault, which still uses Obsidian Sync. The phone asked for the list of changes
and then compared its files. It sent and downloaded nothing before the owner removed the token. Obsidian on Android
sends its requests as expected, so the CORS rules work there.

Such a first sync does not transfer anything for a long time. So the engine now also reports how many files it reads,
and each file that is already the same.

## 2026-12-31 11:00 — The sync is reachable from the internet, with the token (4.3b)

The running service registers the sync requests, and Traefik forwards `https://api.senaev.com/obsidian-sync/` to it.
Traefik reaches only these requests, not the other ones of the service. The token is `OBSIDIAN_SYNC_TOKEN` in Vault.

The merge waits until the owner has added the token: without it, the secret of the whole namespace stops updating and
the service does not start.

Known limit, not changed: Traefik reads a request for 60 seconds at most (`readTimeout`, its default), so an upload that
takes longer fails, although the device waits 10 minutes. A file of 5 MB needs about 0.7 Mbit/s. The setting is for the
whole entry point of Traefik, with all the websites, so the owner decides.

## 2026-12-31 10:35 — The server checks the token (4.3a)

Every sync request needs the token now. The check is inside the function that adds the requests, so they cannot be
registered without it. A wrong token gets 401 before the body is read. The requests are still not registered in the
running service.

Chosen by the agent:

- 4.3 comes before 4.1b and 4.2, because the first test in the real Obsidian needs it.
- The alert comes after more than 5 refused requests in 15 minutes. The log has no token and no address of the request.
- The planned limit on failed attempts is not here. It waits for the decision of the owner (4.3c).

## 2026-12-31 10:15 — The sync runs in the plugin (4.1a, last part)

The plugin can sync a vault. The status is in the status bar and in the settings of the plugin.

The first version had settings for the server, the device name and on/off. The owner does not need them: only the token
is entered, everything else is in the code. So the sync is on in a vault that has the token.

Checked with two vaults in memory, the real plugin module and the real sync routes on the same computer: a note arrives
in less than 100 ms, edits of both devices are merged, turning off and on works also during an upload without an answer,
and nothing is sent without the token. Not checked in the real Obsidian: it does not run in the container of the agent.

Chosen by the agent:

- The token is a secret in the keychain of Obsidian, `senaev-sync-token`, so the plugin has no field for it. In the
  code of Obsidian 1.16.2, the keychain is separate for each vault, so a test vault does not sync by itself.
- The name of the device is `mac` or `android`. Two Android devices look the same in the logs.
- The plugin skips changes in `.obsidian/` until 4.2.
- The plugin needs Obsidian 1.11.4 or newer, for the keychain. Before, it was 1.6.6.
- Turning the sync off cancels the running requests. The next sync continues with the files that are left.

## 2026-12-31 09:40 — `fetch` instead of `requestUrl`, and a time limit for each request (4.1a)

The owner asked why the waiting request has a limit of 40 seconds. The agent found that the other requests had none: a
lost answer to one of them would stop the sync until Obsidian starts again. The owner proposed usual HTTP requests
instead of `requestUrl`, and agreed to this plan:

- The plugin uses `fetch`, because it can cancel a request. `requestUrl` can only stop waiting for it.
- The server allows requests from the pages of Obsidian (CORS). This is not a protection: the token is.
- The limit is 40 seconds, and 10 minutes for a request with the contents of a file.

This step adds the limits. A lost answer to the waiting request now counts as a failure, so the next sync comes 10
seconds after the limit.

## 2026-12-30 21:40 — The loop that decides when to sync (4.1a)

`startSyncLoop` runs the sync engine again and again: after an edit on the device, after a change on the server, and
after a failure. The plugin does not use it yet.

Chosen by the agent:

- Only one sync runs at a time. Edits made during it lead to one more sync after it.
- After a failure, or when a file could not be synced, the next try comes after 10 seconds, or earlier after an edit.
- The device waits 40 seconds at most for the answer to its waiting request, longer than the 25 seconds of the server.
  A phone that changes the network can lose the answer without an error.
- The actions `connection_lost` and `connection_restored` are now `interrupted`, with the message, and `resumed`. The
  reason is not always the connection.

## 2026-12-30 21:30 — A separate request waits for the next change (4.1a)

`GET /obsidian-sync/changes` now always answers at once. The waiting is a new request, `GET /obsidian-sync/wait-for-next-change`.
No device uses them yet.

Chosen by the agent, while it planned how the sync runs in the plugin. With one request for both:

- An edit made on the device had to wait up to 25 seconds, because each sync starts with the question about changes.
- An answer that arrives during a sync can already be old, and the device could take an old version for a new one.

The price is one more small request for each change.

The owner asked for a name that says that the request waits, and whether server-sent events would be better now. The
agent advised to keep the waiting request: `requestUrl` of Obsidian cannot read a stream, `EventSource` cannot send the
token in a header, and `fetch` needs CORS on the server. Only `waitForNextChange` would change, so it is possible later.

## 2026-12-30 21:15 — The files and folders of the vault (4.1a, third part)

The sync engine can now read and change a real vault through the API of Obsidian. A test syncs a vault with another
device, with a merge, a new folder and a deletion. The plugin does not use it yet.

Checked in the published code of Obsidian 1.16.2, because its documentation does not say it:

- `Vault.process` reads, compares and writes a note as one step, and writes nothing when the text stays the same.
- A new file or folder is refused when the same name in another letter case is there.
- Obsidian sets the given times on the Mac and on Android.
- When an open note has text that is not saved yet, Obsidian merges it with the new contents of the file.

Chosen by the agent:

- A deleted file goes to the trash that is chosen in the settings of Obsidian. It is one more way back after a wrong
  deletion.
- An attachment is compared and then written in two steps, because Obsidian has one step only for texts. An edit exactly
  between them would be lost.
- The plugin needs Obsidian 1.6.6 or newer. Before, it was 1.4.0.

Changed after the review by Codex: a file that the user changes during the comparison is not deleted or replaced. Its
modification time must be the same before and after the reading.

## 2026-12-30 21:05 — The sync state of a device in IndexedDB (4.1a, second part)

The plugin can now keep what the sync remembers between its runs: the last synced entries, the texts for the next merge,
the sent changes and the last handled change. A test with the engine shows that after a restart the device reads and
sends only what has changed. The plugin does not use it yet.

Chosen by the agent:

- The library `idb` instead of the bare IndexedDB, which works with events, not promises. `fake-indexeddb` is for tests
  only.
- A synced path, its text and its sent change are saved together, so a crash cannot leave only a part of them.
- All vaults of a device share one IndexedDB, so each vault gets its own database. Otherwise the test vault would mix
  with the real one.

## 2026-12-30 18:25 — The HTTP client of the sync (4.1a, first part)

The device side of the requests: it asks for the changes, downloads a file and sends a change. One test runs two devices
in memory against the real routes of the server, with a merge. The plugin does not use the client yet.

Chosen by the agent:

- 4.1a is split into four parts: the HTTP client, the sync state in IndexedDB, the files of the vault, and the sync in
  the plugin with the settings and the status.
- The client is in senaev-utils, next to the engine, and gets the function that sends a request. So it is tested without
  Obsidian.

Decided by the owner: the device does not check the hash of a downloaded file. HTTPS already protects the contents, and
the server checks the hash before it sends them.

## 2026-12-30 17:50 — The dashboard and the alerts of the sync (3.3b)

The **Obsidian Vault** dashboard has three new rows: the sync, its conflicts and its problems. There are three new
alerts: a conflict kept something twice, the requests of a device fail, the disk checks fail.

Chosen by the agent:

- A request can fail by accident, for example when a file changes during a download. So the alert comes only after more
  than 5 failures of one device in 15 minutes.
- The first conflict after a restart also raises the alert. Checked on another counter of the service in
  VictoriaMetrics: `increase` counts the first value of a new counter.

## 2026-12-30 17:35 — Metrics of the sync (3.3a)

`/metrics` counts the requests by device, action and result, the conflicts, the disk checks and their differences. It
also has the last contact of each device and the time of a delivery. Until the devices connect (4.3), only the disk
checks have values.

Chosen by the agent:

- 3.3 is split: first the metrics, then the dashboard and the alerts that use them.
- The time of a delivery starts at the last edit of the file, not when the server gets it. The server answers a waiting
  device at once, so its own part is always near zero. A device that was offline makes this time long.
- A conflict has the label `kept_twice`, so the alert does not repeat the rule.

3.2 is complete: its last part is merged.

## 2026-12-30 17:10 — The server logs how a device resolved a conflict (3.2d, last part)

The upload of a resolved file has the report in the query, as JSON, and the server checks every field of it. After the
file is saved, one log line has the kind of the conflict and the hashes of all four versions. The alert comes with 3.3.

Chosen by the agent: the report is not a separate request, because then a lost connection could leave a file without its
report, or a report without its file.

Changed after the review by Codex: the device sends the hash of the server version too. The server read it from its index
before, but when a folder replaces the file, the folder arrives before the copy, and the hash is not there anymore.

The first two parts of 3.2d are merged.

## 2026-12-30 16:45 — A device sends folders and deletions (3.2d, second part)

`PUT /obsidian-sync/folders` creates a folder, and `DELETE /obsidian-sync/files` deletes a file or an empty folder. A file
can replace a folder and the reverse. The comparison of the version is the same as for files.

Chosen by the agent:

- One request deletes both files and folders, because the index knows what is at the path.
- The server never deletes a folder with something in it, also when it is a file that does not sync.
- Two pull requests: first the vault store creates and deletes folders, then the requests.

Checked with a real connection and a real disk: each request, a folder with a hidden file and with a symbolic link. The
checks of the disk after them found no differences.

## 2026-12-30 16:05 — The query of a request is unknown until it is checked

Decided by the owner: the code takes the query as `unknown`, checks that it is an object and then checks every field.
Each request has one function for this, and the types describe only a checked query.

## 2026-12-30 15:40 — A device sends a file (3.2d, first part)

`PUT /obsidian-sync/files` saves a file when the device has seen its last version, and otherwise answers `409`. The
comparison of the version and the write are under one lock, so of two devices that send at the same time only one wins.

Chosen by the agent:

- 3.2d is split into files, folders with deletions, and the reports about conflicts.
- The contents are the body, and everything else is in the query, like in the other requests.
- The file on the disk gets the modification time of the device, so the next check of the disk finds no difference.

Checked with a real connection and a real disk: an empty file, a file of 100 MB, a Cyrillic name, an outdated version.

3.2c is in production.

## 2026-12-30 15:05 — One place for all the requests, and the download stays by hash

Decided by the owner:

- A device downloads a file by its hash, so the server compares the hash and the device does not. For a short time the
  request was by the path of the file, with the comparison on the device. That was not merged.
- All the requests are in one function, `registerSyncRoutes`.

The agent put the hash in the query, `GET /obsidian-sync/files?hash=<hash>`, so reading, writing and deleting a file
have the same path.

## 2026-12-30 11:35 — The paths of the requests have simpler names

Decided by the owner: the path is `/obsidian-sync/` instead of `/sync/v1/`, without a version. Nobody calls these
requests yet, so nothing else changes.

Decided by the owner: no separate host `sync.senaev.com`. The requests use the existing `api.senaev.com`. Traefik can
send one path of a host to another service, so `/obsidian-sync/` goes directly to `obsidian-sync`, and the other paths
still go to `cluster-helper`.

## 2026-12-30 11:20 — A device downloads a file (3.2c, second part)

The server finds the path in the index by the hash and sends the file.

Chosen by the agent: the server reads the whole file into memory and compares its hash before it sends anything. The
plan had a stream. But a stream sends the first bytes before the hash is known, so the device could get a half-written
file of `ob` and would have to find it itself. The whole vault is 70 MB, so one file in memory is no problem.

## 2026-12-30 10:20 — A device gets the list of changes (3.2c, first part)

`GET /sync/v1/changes` answers at once when there is something new, and otherwise waits up to 25 seconds for a change.
Nobody can call it yet: it is not registered in the service before the public route and the token exist (4.3).

Chosen by the agent:

- 3.2c is split: the list of changes, and the contents of a file.
- The name of the device is in the query, because a header cannot have Cyrillic letters.

Found with a real connection: a waiting device could hold back the restart of the service, because its connection
stayed open after the answer. Now the answer of a closing server also closes the connection.

3.2a and 3.2b are in production, and the service started without errors after both. The quick check found its first
real changes on the disk, made by `ob`.

## 2026-12-30 10:12 — Reading will lock the file too

Decided by the owner: a read locks the file with the same mechanism as a write, instead of the comparison of the file
before and after the reading, because it is simpler. The lock of a read is not exclusive: it stops only writes, and the
number of readers is not limited. It is done after `ob` is removed (new step 7.2), because `ob` does not take our
locks. Until then the comparison stays (3.2b).

Suggested by the agent: a read waits for a write and does not fail.

3.2a is merged: the vault store updates the index with each write. The review found that the time of a written file was
read after the write, so a change by `ob` right after it could be missed. Now the time is of the written version.

## 2026-12-30 08:42 — A file that changes during the reading is read again (3.2b)

Before, the usual reading of a file returned the bytes even when `ob` changed the file meanwhile, so a reader could get
half of the old text and half of the new one. Now the store reads until the size and the times are the same before and
after the reading.

Chosen by the agent:

- There is no limit of attempts: the writes of `ob` are short, and a cancelled command stops the reading.
- The reading in parts still fails instead. A download must start again from its first part, and the check of the disk
  runs again after 5 seconds anyway.

## 2026-12-30 08:10 — The vault store will update the index

Decided by the owner: the vault store updates the index with each write, for every feature and device, not only for the
MCP tools. The store already locks the files of a write, so the index changes under the same lock. The check every 5
seconds stays only for the changes by `ob`.

Asked by the owner: is a file checked again after it was read? Yes, in both ways to read a file. But only the reading in
parts (downloads and the check of the disk) refuses a file that changed meanwhile. The usual reading only does not keep
it in memory, and still returns the bytes, which can be half-written, because `ob` writes into the file itself. Suggested
by the agent: read the file again (3.2b).

Checked in production after 3.1d: the first full check took 10.9 seconds and added 4,408 files and folders, `ob` started
after it, no restarts, no failed checks. The service uses 0.14 of a core, before it was 0.05, most likely because of the
quick check every 5 seconds.

## 2026-12-29 21:20 — The service checks the disk (3.1d)

The service keeps the index in `/sync-state`, a new folder on hetzner next to the vault. It makes a full check at start
and a quick one every 5 seconds. No device uses the index yet.

Chosen by the agent:

- `ob` starts only after the first full check, because that check takes a missing file as lost.
- When the full check fails, `ob` starts anyway, and the full check is repeated every 5 seconds until it succeeds.
- At the first start the index is empty, so the log gets one line for each file and folder of the vault, once.

Found: a file that is deleted less than 5 seconds before the service stops is taken as lost at the next start. It has
no effect before devices use the server. In 3.2, the deletions by the MCP tools go to the index first; the same case
for `ob` stays until `ob` is removed.

## 2026-12-29 21:10 — The check of the whole disk (3.1c)

It reads the vault, compares it with the index and accepts the differences. The service does not use it yet.

Chosen by the agent:

- 3.1c is split: the check itself, and its use in the service (3.1d).
- When something cannot be read, the whole check fails and changes nothing. The next one tries again.
- While `ob` runs, there is no check at each read from the disk, because the scan every 5 seconds finds the same. It
  moves to stage 7. The scan also finds the writes by the MCP tools, Telegram and reminders, so a moved device gets
  them up to 5 seconds later. Uploads by the devices will go to the index at once.
- Hidden files outside `.obsidian/` are not synced: the trash, Git and temporary files. Obsidian Sync does the same.

Decided by the owner: in `.obsidian/`, only the files that Obsidian Sync syncs are synced. The first list had only
exclusions, so the caches and logs of plugins would sync too. The new list is from the code of `obsidian-headless`
0.0.14. Our plugin's own folder in `.obsidian/plugins/` still does not sync, and `node_modules` does not sync anywhere.

## 2026-12-29 20:55 — The comparison of the disk with the index (3.1b)

It finds what is different, changes the index and logs each difference with the path, the hashes and the times. The
service does not use it yet.

Changed by the agent, against the earlier plan: a file at a deleted path is always accepted. The plan was to finish an
interrupted deletion when the file has the hash of the deleted one. But a file that the user deleted and restored also
has this hash, so the server could delete it again. The price: if the service stops between the two steps of a
deletion, the file comes back, and the user deletes it again. The index no longer keeps the hash of a deleted file.

Also chosen by the agent: a file with the same contents and a new modification time gets a new version. The devices
see equal contents and do nothing.

## 2026-12-29 18:55 — The index of the server (3.1a)

The first part of the server: a SQLite database with one row for each path. The service does not use it yet.

Decided by the owner: the index does not remember lost files. When a file is missing on the disk, its row is removed
and the state ID is new. A device that has the file still sends it back. The price: the alert does not stay until the
file is back, and the lost paths are only in the log.

Also decided by the owner: only the state ID is stored apart from the rows. The last version is the largest one of the
rows. It never goes down in one state, because only a loss removes rows, and then the state ID is new too.

Chosen by the agent:

- 3.1 is split into three pull requests: the index, the comparison with the disk, and their use in the service.
- The row of a deleted file keeps the hash of the file. After a crash between the two steps of a deletion, the server
  can tell the old file, which must be deleted, from a new one at the same path.

## 2026-12-29 18:30 — Random tests, and a bug that they found (2.2g)

Three devices edit, move and delete files and sync in a random order, with interruptions and losses on the server. At
the end all devices must be equal, and only words that a user removed may be missing. The test runs 10 histories. By
hand it ran 60,000 of them without a problem.

**A bug that lost text, fixed (G12).** A device deletes or moves a file, the server saves the deletion, and its answer
is lost. Then the user brings the file back. The next sync saw an unchanged file and a deletion on the server, and
deleted the file again. In the same way an undone edit came back.

Chosen by the agent: the device stores what it sends before it sends it. If the server has exactly this, it is the
device's own change and not a change of another device.

From the review of #699: another device can have sent the same contents. So this rule never deletes a file: if the file
is deleted here and the server has it, it comes back (G13).

The bug is too rare for the 10 random histories, so it has its own tests.

Not fixed, proposed as accepted (D22): after a loss on the server, a new file at the path of a lost one is synced and
deleted. Then a device that still has the old file deletes it too. To avoid it, the server would have to tell the hash
of each deleted file.

## 2026-12-29 18:05 — Interrupted syncs (2.2f, part 2), and what the server logs

Decided by the owner: the logs must show everything that happens in the sync, with file names and without file
contents. For example: a device sends a file, the server accepts or rejects it, a file changes on the server. The list
of events is in the README, and it is built with the server in stage 3.

Tested with the scenarios G1–G10. The engine needed no changes.

- For G1–G5 a test interrupts the sync after each single step, in two ways: the app closes, or only the connection is
  lost. Each time the next sync must end as one without an interruption: the same files on both devices, the same
  number of versions on the server, and the same number of conflict reports.
- A file that is moved, edited and then fails to upload is deleted at the old path on the server. The new text is on
  the device and is uploaded next time. Chosen by the agent: this stays so, because the device cannot tell such a
  move from a deletion and a new file.

## 2026-12-29 17:46 — Moves, and the letter case of a name (2.2f, part 1)

Tested with the scenarios E1–E8.

Decided by the owner: the contents of a moved file are sent again. Sending only the hash is an optimization, and it is
skipped for now. It was ready in #696, which is closed without a merge.

Chosen by the agent:

- A Mac and Android do not keep `Note.md` and `note.md` as two files. So the device that receives such a rename deletes
  the old name first. The device that sends it still uploads the new name first, so the server always has the contents.
- For this the server must accept a path from a device that differs from another one only in letter case. Before, the
  plan was to reject every such path.

Not solved: both names can stay on the server when another device edits the old one at the same time. See the risks in
the README.

## 2026-12-29 17:22 — The devices refill the server after a loss (2.2e)

When the server has a new state ID, the device brings back the files that the server does not know. Tested with the
scenarios D1–D21.

Decided by the owner: after a loss, two different versions are merged, and the newer one does not win by its
modification time. With the time, the last edit of one device could replace an edit of another one, and a wrong clock
could choose the wrong file.

Chosen by the agent:

- This merge does not use the last synced text, because the version of the server can be older than it. All different
  lines stay, so an old line can come back.
- In the first sync of a device the newer file still wins. Otherwise a very old vault would bring old lines back into
  many notes.
- The device stores the state ID with each last synced path, not only once for the vault. After an interrupted refill
  it still knows which versions belong to the new state.

## 2026-12-29 15:22 — The engine resolves conflicts (2.2d)

A path that changed on both sides is resolved by the merge rules, and the device reports it with the upload.
Tested with the scenarios B, C, F6–F8.

Decided by the owner: resolving a conflict and syncing are separate.

- `resolveConflict` changes only the device. After a merge, the server version becomes the last synced one, so the
  merged file is a usual local edit. The normal sync sends it.
- When one side deleted the file, and in the first sync, there is no conflict: `planSync` chooses the version.

Chosen by the agent:

- For a conflicted copy, the local file is renamed. Then the copy is a usual new file, and the old path takes the
  server version. If the connection is lost in between, the old path stays empty until the next sync.
- All conflicts are resolved before the other changes, and then the plan is made again.
- The report is stored with the last synced state until it is sent. If the server changes again before that, the
  reports of the merges are joined into one.
- After a `409` the whole sync is repeated at once.
- A conflicted copy that an interrupted sync already made is used again, so there is no second copy or report.
- A setting that both sides changed is reported even when the result is equal to the server version. This report is
  lost if the server changes the file again and then the connection breaks between the download and the report. It is
  only a log line, without an alert.

From the review of #676: a moved file stays at its old path until it is saved at the new one (E9).

## 2026-12-29 13:23 — The merge rules are merged, new names, tests go with their code

The specification (#671), the merge of notes (#673) and the merge of settings (#674) are merged.

Decided by the owner:

- A type name says where the type is used: `Client…` only on a device, `Server…` only on the server, `Sync…` on
  both. So `ClientFileSystem` works with the real files, and `ClientSyncState` keeps what the device last synced.
- Tests and their helpers go in the pull request of the code that they test. The device in memory (#675) is
  therefore part of the engine (#676).

## 2026-12-28 10:23 — The engine syncs changes on one side (2.2c)

`syncVault` compares the three states of every path, chooses what both sides must have, changes the side that
differs, and then stores the last synced state. Tested with two devices and a server in memory: the scenarios A
and F1–F5.

- A conflict and a new state ID are not supported yet: such a path, or the whole sync, is reported and nothing
  changes.
- Files are hashed with Web Crypto, because Obsidian on Android has no `node:crypto`.
- The device storage reads the text of one file at a time, not all texts at start.

## 2026-12-28 10:20 — 2.1c is ready

Settings are merged by key, or by item for a list. Plain text is merged like a note. Any other file gets a
conflicted copy. In the first sync the newer file wins for every type.

## 2026-12-28 10:17 — The specification is approved, 2.1b is ready

The owner approved the description of the sync (#671), so the code continues. First the finished parts change to
the new design (2.1b, 2.1c), then the engine.

2.1b: `diff3` by lines, then by words, with `node-diff3` instead of `diff-match-patch-es`. The merge also returns
the number of lines kept twice, and in the types a conflict report replaces the dropped pieces. A test with 500
random merges checks that no added or changed word is lost.

## 2026-12-28 10:08 — An alert when a conflict keeps something twice

Decided by the owner in the chat: a conflict that duplicates information is logged and raises an alert. Until now a
merge had no alert.

Chosen by the agent:

- The device reports it with the upload, because the server does not merge and cannot see it.
- No alert when both sides only added lines in the same place, for example two diary records: nothing is twice.
- The alert works from the first moved device, also while `ob` runs, because it comes from our own merge.

## 2026-12-28 10:05 — The same idea for every type of file

Decided by the owner in the chat, instead of the rules of Obsidian Sync:

- Settings are compared by key with the last synced version. Until now the server value won for every key, so a
  local change was lost when the other side changed another key.
- Plain text is merged like a note.
- Of any other file both versions stay, the local one as a conflicted copy.

Chosen by the agent: in the first sync of a device the newer file wins for every type. Otherwise a device with an old
vault would make a copy of every file that differs.

## 2026-12-28 09:56 — Another merge of notes, long polling stays

Decided by the owner in the chat:

- Long polling, not server-sent events.
- The merge of notes keeps as much information as possible.
- No 3-minute rule.

An example showed that diff-match-patch can lose the server edit without reporting it: from "Meet on Monday", the
local "Meet on Tuesday" and the server "Meet on Friday" it made "Meet on Tuesday". Six methods were compared on
examples and on 20,000 random merges. The results are in the README.

Then the owner chose `diff3` by lines, then by words, where both lines stay when the same words changed. No code
changes, this merge included, until the description of the sync is finished.

Notes of the agent: reconcile-text is made for this case, but it can glue lines together and move words to another line, and
it ships WebAssembly. The first sync of a device still takes one version of a note: merging a vault that
is months old would bring back old lines in every note.

## 2026-12-28 09:23 — The client keeps its state in IndexedDB

Decided by the owner in the chat: the last synced state is in a database, because files can be slow on a phone,
and the database is IndexedDB. Chosen by the agent: only files with another modification time are read.

## 2026-12-28 09:04 — A short description of the sync

Asked by the owner: [one short document](../../senaev-utils/src/obsidianSync/README.md) about the whole sync. It
lives next to the code, not in the project, and is kept up to date with every change of the design. The owner
reviews it before the implementation continues, so step 2.2c waits for that.

## 2026-12-26 20:17 — Existing solutions checked again, the design is simpler

The owner asked whether we invent something that is already solved. Checked again: Self-hosted LiveSync now has
a command-line program that syncs a plain folder, so it could replace `ob`. Syncthing does not merge texts.
The design itself is a known approach; the sources are in the README.

Decided by the owner in the chat:

- Continue with our own server and plugin. An approach to implement is wanted, not a ready tool.
- No old versions of files on the server and no restore: over-engineering, there is a Git backup. This drops
  step 3.2 and stage 6, and the local text is no longer sent after a merge. Later steps of stage 3 have new numbers.
- No limit on mass deletions: it only adds complexity. Instead, the server compares the disk with its index at
  start and while it runs, logs each difference with the hashes and the times, and alerts.
- A missing file is asked from the devices.
- A file with a different hash is kept as it is, for simplicity. It is not asked from the devices.
- While `ob` runs, differences are logged without an alert.
- Tests must cover all scenarios: losses on the server, conflicts, deletions. They are listed in
  [2026-12-26-20-17-sync-scenarios.md](2026-12-26-20-17-sync-scenarios.md).

Chosen by the agent:

- The state ID goes with every request. Without it, a write could replace the wrong text when a version number
  of the old state also exists in the new one.
- To ask for a lost file, the server takes a new state ID, so it needs no other mechanism.
- After a new state ID, a file that changed on one side only: the newer modification time wins.
- A recorded deletion is still a deletion after a new state ID. Only a missing record is not.
- Every read from the disk and an hourly check compare the contents.
- A restore from the Git backup is tested before the first device moves.

## 2026-12-24 12:36 — The types of the client engine (step 2.2a)

Step 2.2 is split into six pull requests, because the target size of one is now 250 changed lines (decided by
the owner).

Chosen by the agent:

- A change of a local file names the content that it replaces. When the file has other content by then, for
  example because the user is typing, nothing is written, and the engine looks at the file again.
- The hash will come from Web Crypto: the helper `sha256Hex` uses `node:crypto`, which a phone does not have.

## 2026-12-24 12:20 — The plugin gets a sync log

Asked by the owner: the plugin has a command "Open sync log" that shows the updates and actions of the sync
in real time. It is step 4.1b, and the engine (2.2) reports the actions for it.

Chosen by the agent: the log opens in a tab, never contains the text of notes, and keeps the last 1,000
lines on the device, outside the vault. So after a restart it still shows why a note changed.

## 2026-12-24 10:10 — The merge rules (step 2.1)

Step 1.5 works in production: no restarts, no warnings or errors in the logs, the same file counts, and the
smoke test passes. Only about 0.1–0.5% of the reads came from memory, because files stay there for just one
second. The new dashboard rows are in Grafana, but nobody has looked at the drawn panels yet.

The rules are in `senaev-utils/src/obsidianSync/`, not used yet. Reading the code of `obsidian-headless`
0.0.14 again showed a rule that the design had missed: in the first sync of a device, a newer server file
wins. Without it, a device with old files would upload them over newer ones in stage 5.

Experiments with `diff-match-patch-es` 2.0.1:

- With the rough comparison that today's client uses, a merge lost the server edit between several local edits
  in two cases, and reported no dropped pieces. The normal comparison kept it in both.
- When the server had deleted the edited line and a similar line was next to it, the edit went to that line
  and counted as applied. For example, a tick on a deleted task went to the next task.

Chosen by the agent:

- The normal comparison instead of the rough one, although the results can differ from today's.
- The history will keep the local text of every merge, because the count of dropped pieces does not show
  every loss. Merges are rare, so it costs little.
- Where a device has a folder and the server a file with the same name, the server file is saved as a
  conflicted copy. Today it is rejected.

## 2026-12-24 09:30 — The store keeps files in memory for one second (step 1.5)

Step 1.4c works in production: no restarts, no warnings or errors in the logs, the same file counts, and the
smoke test passes. After the start, the pass every 15 seconds read no notes, because none had changed. No
post was pushed again. The milestones were not opened there.

Chosen by the agent:

- **`lru-cache` does the caching:** age, memory limit and the least recently used files. The service already
  had it through another package.
- A file that changes while it is read is not kept.
- After a failed write, for example a conflict, its files are forgotten, so the retry reads the disk.
- `readPart`, for downloads in parts, always reads the disk.
- The counters of reads have a new label, `from`: `memory` or `disk`.

Decided by the owner: `stat` does not compare the file with its copy in memory. So when `ob` changes a note
less than a second after it was read, the Telegram post sync can miss that edit until the next one. The case
is too rare for extra code, and it ends with `ob`.

Asked by the owner: by the end of the project the file tree is in memory too, in a separate instance, and the
cache of the contents is named `VaultFileMemoryCache`. The agent put the tree into step 7.3, after `ob` is
gone: until then, the tree in memory could differ from the disk.

The dashboard **Obsidian Vault** has two new rows, "Memory cache" and "Reads and writes". With a time of
1 second, the memory is almost always empty at the moment of a scrape.

## 2026-12-24 07:19 — Milestones and the Telegram post sync use the store (step 1.4c)

Step 1.4b works in production: no restarts, no warnings or errors in the logs, the same file counts as before,
and a public note, a public image and a short link open. Creating a short link was not tested there. The job
search round of the night wrote its record through the store (1.4a).

Now only the store reads and writes the vault, and an ESLint rule keeps it so. Its exceptions, chosen by the
agent: the store itself with its byte reader, `public-static` (see step 1.4b), and the watcher of the
Telegram post sync, which reads no files.

Chosen by the agent:

- The Telegram post sync hears from the store about each note that the service itself changes. The watcher and
  the pass every 15 seconds stay for the changes by `ob`.
- That pass read every note of the vault each time. Now it reads only the notes whose time changed.
- When a note changes while the link of its new post is written into it, the write fails and the change is
  kept. The next pass writes the link again.
- The images of a post are read through the store, so `TelegramRichMessageMedia` in senaev-utils has the
  contents of a file instead of its path.
- An image in `.trash` or `.obsidian` is not used in a post any more.
- The stored hashes of the pushed notes keep their format. Otherwise every note with an image would be
  pushed again after the deploy.

## 2026-12-23 23:10 — Short links, public files and the file counts use the store (step 1.4b)

Step 1.4a works in production: no restarts, no warnings or errors in the logs, and the diary has its own
name in the metrics. Not tested there yet: a new reminder and a job search record.

Chosen by the agent:

- **`public-static` stays outside the store,** as an exception for the ESLint rule of 1.4c. The library that
  serves it (`@fastify/static`) can read only from the disk. It gives partial downloads, browser caching and
  streaming of large files, which we would have to write again. It only reads, so it cannot overwrite a
  change.
- A new store method, `listWithStats`, lists files with their size and time. The scan of step 3.1 needs
  the same.
- A file or folder that is removed during the count of the files no longer makes the whole count fail.
- When several public files have the same name, the first path in alphabetical order is served. Before, it
  depended on the order on the disk.

Asked by the owner in the review (#615): reuse the existing error answers. `sendError` and `sendBadRequest`
of the diary routes are shared now, so the public file routes answer errors as JSON, not as plain text.

## 2026-12-23 22:40 — Reminders, job search and diary tracking items use the store (step 1.4a)

After the faster link search (#611), the same test in the real vault took 7.3 s for the delete (21.9 s
before) and 7.9 s for the move (9.3 s before). The cause of the rest is not known yet. The owner agreed to
start 1.4 and leave it for later; step 1.5 is a good moment, because it adds the metrics of the cache.

Chosen by the agent:

- Step 1.4 is three pull requests. Milestones go together with the Telegram post sync, because both use
  the same code to find the notes.
- Reminders, job search and diary now have their own source names in the metrics.
- A missing reminders note is an error now. It was created before, but a name does not say in which folder.
- `VaultToolsConfig` has no `root` any more, so a vault tool can reach the files only through the store.
- When another program changes the reminders file or the job search note between the read and the write,
  the request fails and that change is kept. Before, the request could overwrite it.

Asked by the owner in the review (#613, #614):

- The code declares a note by its name, not by its path, so the owner can move it to another folder.
  `findNoteByName` finds it, and fails when several notes have the name. Daily notes keep their folder,
  because the code creates them.

## 2026-12-23 22:05 — Step 1.3 works in production; faster delete and move

A test with a temporary note in the real vault passed: create, edit, an edit with an old hash (refused with
`conflict`), move, delete. The six writes of the store took about 0.03 s in total. But the whole move
took 9.3 s and the delete 21.9 s, and a tool call is stopped after 60 s by default. Most of the time goes to
finding the links to the file, in code that is older than the store.

The owner agreed to fix this before 1.4. A link with a folder in it is now compared only with the files of
the same name, not with every file of the vault. Delete now parses only the notes that can contain a link to the file, as move already did.
In a made-up vault of 4,000 notes, delete takes 0.8 s instead of 3.7 s, and move 0.9 s instead of 1.9 s.

## 2026-12-23 19:15 — The MCP tools write through the store (step 1.3)

Step 1.2 works in production: a search of the whole vault (3,968 notes) takes 1.7–2.2 s, and it took
2.4–3.7 s earlier the same day. Now the tools that write use the store too, SQLite included. Each command
prepares its changes in memory and makes them in one `write`. Chosen by the agent:

- A command that changes several notes (move, diary records, tracking values) checks all of them before it
  writes the first one.
- A note is not read back after the write. The next edit still finds any other change, because it needs
  the hash of the version it changes.
- An upload is kept in memory (25 MiB at most) instead of a temporary file in the vault.
- A move of a note creates the new file first and removes the old one last, as before, so a failure
  leaves a duplicate and never loses the note.

## 2026-12-23 17:51 — The MCP tools read through the store (step 1.2)

The tools that read, list, search, download and query SQLite use the store, and `/metrics` shows its
counters. Chosen by the agent:

- The store got `readText`, `readPart` (a part of a file with the size and hash of the whole file, for
  downloads), `stat` and `listFolder`.
- The scans of many notes (search, links, diary) read 32 notes at once, as the reminders already did. One
  read through the store takes about twice as long as before, because the store checks for symbolic links.
  On a local disk with 3,800 notes the one-by-one scan took about 0.39 s before, 0.77 s through the store,
  and 0.32 s through the store with 32 reads at once. Production is not measured yet.
- Everything that uses the config of the MCP tools counts as `mcp` in the metrics, the diary tracking
  items included, until 1.4 gives them their own source.

## 2026-12-23 13:21 — The vault store module (step 1.1)

The owner approved the design (#591). The module is `obsidian-sync/src/vault-store/`; nothing uses it
yet. Chosen by the agent:

- Replacing, removing and moving a file need the hash of the version they change, and fail with
  `conflict` when the file on the disk is another version. So no caller can overwrite an edit it has not
  seen.
- Each part of the service gets its own access with a source name, which labels its metrics and change
  events.
- The store does not decide which files a caller may see. Those rules stay in the MCP tools, because
  other parts write to hidden folders, for example `.trash`.
- Reading a part of a large file, and creating a file from a download, are not in the module yet. They
  come with the first tools that need them (1.2 and 1.3).
- The metrics are not on `/metrics` yet, because they would all be empty. They are added with 1.2.

Asked by the owner in the review:

- Reuse the metrics code of the other services. The counters use `prom-client`, the library and version
  of `nextjs-app`, instead of our own code.
- Support several files by default, and keep the reservation of files inside the store. There is one
  `write` operation: it takes all the writes of a command, reserves their files, and checks every write
  before it makes the first one.
- Use classes. `VaultStore` owns what all features share: the folder, the metrics, the listeners, and the
  memory cache later. `VaultFileManager` reads and writes for one feature and keeps no state, so two
  features never see different contents of one file.

## 2026-12-23 13:10 — `ob` stays in `/vault`, with a 1-second memory until it is removed

Proposed by the owner in the chat, instead of a separate folder for `ob` (the record of 12:55): both
syncs work in `/vault` in parallel, the memory keeps a file for 1 second, and for one day only after `ob`
is removed. It is simpler: no folder client and no second copy of the vault for `ob`.

Added by the agent, to be approved with the pull request:

- The second is counted from the read or write of the disk, not from the last use, and a write always
  reads the disk first.
- A scan every 5 seconds finds the changes by `ob`. The comment in `watchVaultForNoteChanges.ts` says that a
  watcher stops reporting edits of a file after the service has replaced it.
- The history saves each version when it appears, because `ob` replaces files without asking us.

The numbers of the stages changed: the check of the Git backup is now 5.2.

## 2026-12-23 12:55 — One controller of the files, and the plan in stages

Decided by the owner in the chat:

- Only one controller reads and writes the disk, and a file in memory is used without a check of the
  disk. The first design compared size and `mtime` on each read, because `ob` writes to `/vault` too.
- The project is split into stages with small pull requests; the shared module is one of the stages.
- Approved: the 256 MB memory limit, one version in the history for files over 10 MB, the size alert
  changed only after `ob` is removed. For large files on Android the alert is enough.
- The Git backup runs on the Mac, and its check is in the plan (7.2).

Chosen by the agent, to be approved with the pull request: `ob` gets its own folder, and our engine
syncs that folder as one more device. The other way was to keep `ob` in `/vault` and turn the memory on
only after all devices move. It needs no folder client, but until the end there would be two writers. As a
result the memory cache comes in stage 5, not first.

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
