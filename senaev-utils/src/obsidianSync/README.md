# How the Obsidian sync works

**Keep this document up to date.** It is the current picture of the design of the sync, for the server and the
clients. A pull request that changes how the sync works also changes this document. Keep it short.

The reasons are in the [project](../../../projects/2026-12-23-12-29-own-obsidian-sync/README.md), and every case is in
[the scenarios](../../../projects/2026-12-23-12-29-own-obsidian-sync/2026-12-26-20-17-sync-scenarios.md).

## The idea

One server holds the vault. Every device, a Mac or a phone, is an equal client with a full copy.
Devices never talk to each other.

- **The server** gives every change a number. It accepts a new version of a file only from a device that has
  already seen the latest one, so no device can erase an edit that it does not know about.
- **The client** finds what changed, sends and receives files, and resolves conflicts.

```mermaid
flowchart LR
    Mac["Mac<br/>Obsidian + our plugin"] <--> Server
    Phone["Phone<br/>Obsidian + our plugin"] <--> Server
    Server["Server<br/>obsidian-sync"] --- Vault[("Vault<br/>plain files")]
    Server --- Index[("Index<br/>SQLite")]
    MCP["MCP tools, Telegram,<br/>reminders"] --> Server
```

## What each side stores

| Where | What |
| --- | --- |
| Server: vault | The current files, nothing older |
| Server: index | For each path: hash, times, version, deleted or not. And one state ID |
| Client: vault | The current files |
| Client: IndexedDB, last synced state | For each path: the hash, the times and the version that the device and the server last had in common. For a note, a plain text and a settings file also its text, for a merge |
| Client: IndexedDB, sent changes | What the device sent to the server without an answer yet. If the server has exactly this, it is the device's own change, and an undo made since then is sent as a new one. Only a deletion made since then is not sent, because the file can also be from another device |
| Client: IndexedDB, last handled change | The state ID and the version up to which the device knows all changes |

IndexedDB is the database that is built into Obsidian on the Mac and on Android. It is outside the vault, so it
never syncs. If it is lost, the device does its first sync again and deletes nothing.

## Versions

- The server has one counter for the whole vault. Each change of any file takes the next number, and this
  number is the **version** of that file. For example, `Tasks.md` gets 121, `Plan.md` 122, and the next edit
  of `Tasks.md` 123.
- The index is not a history. It has one row for each path, and a new change overwrites the row.
- The row of a deleted file stays forever, marked as deleted. Without it, a device that was offline would never
  learn about the deletion and would keep the file. A row has no contents, so it takes almost no space.
- The **state ID** is a random name of the index. If the server loses data, it takes a new one. Then the
  old version numbers mean nothing, and the devices compare everything.

## What is sent

- A file is always sent whole, in both directions, never as a diff. Most notes are only a few kilobytes.
- A move is a deletion and a new file, so the contents are sent again.
- The new file is saved first. If that fails, the old one is not deleted, so the contents are always at one of
  the two paths. A file that was moved and also edited does not look like a move. If its upload fails, the server has
  neither version until the next sync, and the new one is on the device.
- `Note.md` and `note.md` are the same file on a Mac and on Android. So when only the letter case of a name changed,
  the device that receives the change deletes the old name first. The server already has the contents.
- Android forbids some characters in names, such as `?`. The server sends an alert, and the user renames the file. Until
  then, a device with Android gets everything else, but tries this file again and again.

## From the server to a device

1. The device asks: "What changed after version 120 of state `a7f3`?"
2. The server answers at once with the changed paths, their versions and hashes, without contents.
3. The device compares each path (see below) and downloads the contents that it needs, five files at once.
4. When everything is handled, it stores the new version. After a crash it asks again from 120.
5. Then the device sends a waiting request: "Tell me when there is something after version 125." The server answers
   when a change comes, or after 25 seconds. The server cannot contact a device itself, so this is how a device learns
   about a change almost at once. The answer is only a signal, and the device starts again from step 1.

## From a device to the server

1. The device finds its own changes: files that differ from the last synced state. To be fast on a phone, it
   reads and hashes only files with another modification time.
2. It sends each file with the state ID and the version that it replaces.
3. If that version is still the latest one, the server saves the file and answers with the new version.
4. Otherwise another device was first. The server answers `409` and changes nothing. The device gets the latest
   version, resolves the conflict and sends the result.

For example, the Mac and the phone both have version 10 of a note and edit it offline:

1. The Mac connects first and replaces version 10. The server saves its text as version 11.
2. The phone also wants to replace version 10, but the latest one is 11, so the server refuses.
3. The phone downloads version 11, merges it with its own edit, and replaces version 11.
4. The server saves the result as version 12, and the Mac downloads it. Both have both edits.

A resolved conflict has no upload of its own kind. The phone resolves it only in its own vault, then compares again and
sees usual changes:

- It saves a merged file and stores version 11 as the last synced one. Now the file is a usual local edit of
  version 11, like after a rebase in Git.
- It renames a file to `… (Conflicted copy)`. Now the copy is a usual new file, and the old path is free for the
  server version.

## When a device syncs

One sync always goes in both directions. It starts:

- when Obsidian starts;
- after a change on the device;
- after an answer to the waiting request;
- 10 seconds after a sync that failed or left something unfinished, for example a file that the user was typing in.

Two syncs never run at the same time. Changes during a sync lead to one more sync after it.

Obsidian does not report changes in `.obsidian/`. The waiting request ends after 25 seconds at the latest, and the sync
after it looks at all files, so it also finds these changes.

After the sync changed something in `.obsidian/` on the device, Obsidian can still use the old settings until a restart.

A phone that changes the network can lose an answer without an error. So the device cancels a request without a complete
answer after 40 seconds, or after 10 minutes when it sends or receives a file, and takes it for a failed one.

## Reconciliation

For each path the device compares three states: **local**, **server** and **last synced**.

| Local | Server | Action |
| --- | --- | --- |
| Not changed | Not changed | Nothing |
| Not changed | Changed or deleted | Take it from the server |
| Changed or deleted | Not changed | Send it to the server |
| Changed | Changed the same way | Nothing to send |
| Deleted | Changed | Take it from the server: a change wins over a deletion |
| Changed | Deleted | Send it to the server, for the same reason |
| Changed | Changed in another way | Conflict |

"Changed" means different from the last synced state. Contents are compared by hash.

## Conflicts

The rule for all files: compare both versions with the last synced one, and keep as much as possible.

| Conflict | Result |
| --- | --- |
| A note or a plain text (`.md`, `.txt`, `.csv`) | The device [merges the texts](#how-two-texts-are-merged) and uploads the whole result |
| Settings (`.json` in `.obsidian/`) | The device [merges the settings](#how-two-settings-files-are-merged) and uploads the whole result |
| Any other file: image, canvas, PDF, SQLite | Both stay: the server file keeps its name, the local one becomes `… (Conflicted copy)` |
| A text or settings file that cannot be read as such | The same, both stay |
| A file on one side, a folder on the other | The file becomes `… (Conflicted copy)` |

The first sync of a device is an exception: it has no last synced state, and its files can be very old. If a file
differs, the newer one wins, without a merge and without a copy. In `.obsidian/` the server version always wins: the
default settings of a new vault are newer than the real ones and would replace them on every device.

## How two texts are merged

The device merges the texts so that **no added or changed text is lost**. The method is `diff3`, the one that Git
uses, first by lines and then by words:

1. Compare the last synced text with the local one and with the server one, line by line.
2. A line that only one side changed, added or deleted: take that change.
3. A line that both sides changed: compare its words in the same way. If they changed different words, the
   result is one line with both edits.
4. If they changed the same words, **keep both lines**, the server one first. The same if lines were also added or
   deleted right there, because then it is not clear which lines belong together.
5. A line that one side changed and the other deleted stays, with the change.

If both sides created the file, there is no last synced text. Then equal lines are kept once, and different lines
are all kept. The user is never asked, and no conflict marks are added.

| Last synced | Local | Server | Result |
| --- | --- | --- | --- |
| `milk`, `tea` | `milk 2 l`, `tea` | `milk`, `tea`, `eggs` | `milk 2 l`, `tea`, `eggs` |
| `Monday at 10` | `Tuesday at 10` | `Monday at 12` | `Tuesday at 12` |
| `Meet on Monday` | `Meet on Tuesday` | `Meet on Friday` | `Meet on Friday`, `Meet on Tuesday` |
| `old text` | `old text, new idea` | deleted | `old text, new idea` |
| no file | `# Day`, `from phone` | `# Day`, `from Mac` | `# Day`, `from Mac`, `from phone` |

The price is that sometimes an extra line stays, and the user deletes it. When one side is empty, the other one wins.

## How two settings files are merged

This is also `diff3`, but by keys instead of lines, because a line that is there twice would break the file. Each
top-level key is compared on its own:

| Key | Last synced | Local | Server | Result |
| --- | --- | --- | --- | --- |
| `theme`: only one side changed it | light | dark | light | dark |
| `fontSize`: only one side changed it | 16 | 16 | 18 | 18 |
| `color`: both changed it | red | green | blue | blue: the server value wins |
| `width`: one side changed it, the other removed it | 700 | 800 | removed | 800 |

Only the third case loses something, because a setting has one value. If both sides created the file, the keys of
both stay, and the server value wins for a key that differs.

A file that is a list, such as the enabled plugins, is merged by its items: what either side added stays, and what
one side removed goes.

## When something is kept twice

Sometimes the user has to clean up after a conflict: both versions of a line stayed, or there is a new
`… (Conflicted copy)`. The device reports this to the server together with the upload of the result, and
remembers the report until then, also after a restart. Then the server:

- **logs** the path, the device, the kind of conflict, the number of lines kept twice, and the hashes of the last
  synced, the local, the server and the resulting version;
- **sends an alert** to Telegram with the number of such files. The paths are only in the log.

If both sides only added new lines in the same place, nothing is there twice, so there is no alert. The same for a
merge that joined all edits. A setting that both sides changed is logged with its key, without the values and
without an alert.

## When the server loses data

The server compares its files with the index, by hash: all of them at start and every hour, and one file at
each read from the disk. If that one file differs, all files are checked at once. Every difference is logged with the hashes and the times, and raises an alert.

| Difference | What happens |
| --- | --- |
| A file is missing | The server takes a new state ID, and a device that has the file uploads it |
| The contents are different, or the file is new | The server accepts the file on the disk as a new change |

With a new state ID, each device compares all paths by the table above, with three changes:

- **A file that the server does not know is uploaded, never deleted.** Only a file that the server lists as
  deleted is deleted.
- **A file that only the server has is downloaded,** also when the device deleted it while it was offline.
- **Two different versions are a conflict,** also when the file did not change here: maybe an old phone brought back
  an old version. They are merged as if both sides created the file, without the last synced text, because the version
  of the server can be older than it. So a changed line can stay twice and a deleted line can come back, but no text
  is lost. Of an image or another such file both versions stay. For a setting that differs, the server value wins,
  and it can be an old one. The modification time is not used, because the clock of a device can be wrong.

If the server has exactly the last synced version, an edit made here is sent as usual.

The device stores the state ID with each last synced path. So after an interrupted refill it knows which paths are
already compared with the new state, and for them the usual rules work again.

An empty server is filled again by the devices in the same way.

## Logs

The server logs everything that happens, with file names and without file contents: what a device sends, whether the
server accepts or rejects it and why, each change made on the server itself, and what each device receives. Each
device also has its own sync log in Obsidian.

## Limits

- The server keeps no old versions. The Git backup is the way back after a wrong deletion or a bad merge.
- A deletion on a device is always trusted, also when it is a mistake. On the other devices the file goes to the trash
  that is chosen in the settings of Obsidian.
- Nothing syncs while Obsidian is closed.

## Access

Devices use HTTPS with one shared secret token from Vault. It is stored on the device outside the vault.
Logs never have the token or the contents of files.
