# Worklog

## 2026-12-22 15:33 — The project is finished

The owner tested everything on desktop and phone and reported in the chat that it works. During the test they
asked for a better layout of the reminder window: the label "Priority" was cut and the date input was too
narrow. #573 (0.1.80) puts the fields on one grid.

## 2026-12-22 15:09 — The daily list closes and edits reminders; #538 is closed

The owner approved the checkbox (#566, 0.1.77) and the edit button (#567, 0.1.78), and both are merged.
Together with the earlier PRs they cover #538, except the parts the owner dropped, so #538 is closed. The last
check for the Tasks plugin is removed from the code (0.1.79). The mentions of the Tasks plugin in
senaev-utils stay: they describe the format of the reminder line, which did not change.

What remains is the owner's test of the whole list in Verification.

## 2026-12-22 13:52 — The Tasks plugin is deleted; the plan covers what #538 still has

The owner deleted the Tasks plugin and pointed out that the project is not finished: the daily reminder
list is still read-only. They asked to check everything that was wanted and to update the plan.

The agent compared the code of #538, the original PR, with `main`:

| In #538 | On `main` |
|---|---|
| Status rules, index, calendars, three commands, edit window, checkbox clicks in notes | Yes (#539, #540, #544, #546, #550–#552) |
| Daily list with the same filter and order, links to the notes | Yes, read-only (#553) |
| Checkbox in the daily list | No |
| Edit button in the daily list, and an edit window that saves to another note | No |
| Closed reminders struck through in the list | No |
| The list in place of old ```` ```tasks ```` blocks | Not needed: no note has them |

Also found: clicks on checkboxes in callouts and embedded notes are left to Obsidian, one check for the
Tasks plugin is still in the code, and the PRs left the owner's checks on desktop and phone open. The
owner decided in the chat to skip callouts and embedded notes. The rest is in the plan now, and the
project stays open.

## 2026-12-22 13:46 — The 2024 template headings are removed

After the second cleanup the owner decided in the chat to remove the 2024 template headings that have
text under them too. Only the heading lines went; the text and checkboxes under them stay.

- `## What happened` in 46 notes, 12:54.
- `## Start` (144), `## Things` (132) and `## End` (166) in 175 notes, 13:38, with 3 `---` lines that no
  longer separated anything. A dry run found no links to these headings.
- `## End of the day` in 3 notes and `## Tasks` in 1, by the agent through the MCP tools.

```
{"written":46,"first":"2024-05-14.md","last":"2024-06-28.md","changedMeanwhile":[],"problems":[]}
{"planned":175,"written":175,"changedMeanwhile":[],"problems":[]}
```

Backups on hetzner, in `/root/`: `obsidian-daily-notes-backup-2026-12-22-third.tar.gz` and
`-fourth.tar.gz`. After the run of 13:38, daily notes still had 789 checkboxes, and today's list 10
reminders and 0 parse errors.

## 2026-12-22 12:50 — Second cleanup of the daily notes

The owner asked to remove `---` at the start and end of the notes too, and to look for anything else
without a meaning. A read-only survey found the rest. The owner chose in the chat to remove:

- 18 `---` lines at the end of 10 notes (none were left at the start);
- 133 repeated `---` lines with nothing between them, keeping one, and extra blank lines;
- 46 template headings of 2024 with nothing under them;
- 7 navigation lines (`🏠 ⬅️ ➡️`), 11 `For Daily note` lines, and the empty folder `periodic/day/3`.

These stay, as the agent recommended: single `---` lines between pieces of text, 2024 headings with
text under them, and the old habit checkboxes.

It ran like the first cleanup: a dry run, a new backup, and writing only with the same plan hash.

```
notes in backup: 961
{"planned":233,"written":233,"changedMeanwhile":[],"problems":[],"folders":["3/29: removed","3: removed"]}
```

Backup on hetzner: `/root/obsidian-daily-notes-backup-2026-12-22-second.tar.gz`. After it, daily notes
still have 789 checkboxes, and today's list 10 reminders and 0 parse errors.

Before this run, the agent changed the broken `------` line of 2026-02-13 to `---` through the MCP tools.

## 2026-12-22 12:33 — Old daily notes are cleaned

PR #562 is merged, and the owner updated all devices to plugin 0.1.76. The owner approved the change of
the vault `AGENTS.md` and the cleanup rules in the chat, and each node-shell run in Telegram.

Rules: remove the `# YYYY-MM-DD` heading, `---` lines and extra blank lines above the first text, and
the `⬆️ Daily Note ⬆️` marker. Everything else stays. Two dry runs changed the plan:

- In 98 notes (2025-12-01 to 2026-03-09) the heading and the separator are joined, `# YYYY-MM-DD---`.
  The owner agreed to remove these too.
- 2026-02-13 closes its properties with `------`, so the first script took the diary text as properties.
  The script skips such a note now, so this run did not change it.
- 3 notes (2016-02-08, 2020-06-16, 2023-03-18) had only the heading. The owner chose to clean them too,
  so they are empty.

The real run wrote only after the hash of its plan matched the last dry run:

```
notes in backup: 961
{"planned":950,"written":950,"changedMeanwhile":[],"problems":[]}
```

Removed: 807 headings, 1892 separators, 33 markers, 4443 blank lines. Backup on hetzner:
`/root/obsidian-daily-notes-backup-2026-12-22.tar.gz`.

Checked after it through the MCP tools: daily notes still have 789 checkboxes, today's list still has
10 reminders and 0 parse errors, and no daily note has the marker or a heading line with its date
(2025-02-11 has the date inside a list item, left as it is).

## 2026-12-22 11:26 — The global API for Tasks queries is removed

PR #561 is merged. This step removes `window.senaevPersonalTools` with its three adapters (plugin 0.1.76).
The one-string sort key existed only because `sort by function` of the Tasks plugin takes one value:
`compareReminders` compares priority, path and line directly now.

## 2026-12-22 11:16 — Reminders written in daily notes are listed

PR #560 (new daily notes with only properties, plugin 0.1.74) is merged. Next step of the plan: the
`periodic/` exclusion is removed from the shared filter, so the plugin (0.1.75) and the MCP tool list a
reminder of a daily note by the same rules as any other.

By the survey of 2026-12-22, daily notes have 0 open reminders, so today's list does not change.
Past notes also list the diary checkboxes with a ✅/❌ date (224 of 789) on the day they were closed.
Checkboxes without a date are in no daily list.

## 2026-12-22 10:55 — New daily notes have only properties

Changed in senaev-utils, obsidian-sync and the plugin (0.1.74) together:

- The template is only the empty tracking properties. Only a blank note gets them: a frontmatter-only
  note is a normal daily note now, so filling it would bring back a property that the owner removed.
- The plugin fills a blank note on create and rename. On open it does so only for today and later
  days, and no longer on each change, so a past note without text stays as it is.
- A diary record goes at the end of the note. The code that looked for the marker is removed: the owner
  pointed out that it is not needed. In the older notes that still have the marker, new records go
  below it until the final cleanup.
- The `*-reminder` checkboxes and the code that rendered them are removed.

obsidian-sync must be deployed with it: the old version refuses a diary record in a note that has text
and no marker. Both ship on the same merge, but the pre-release of the PR runs against the old server.

## 2026-12-22 10:47 — Owner: clean the old notes at the end, start step 1

The owner decided in the chat: the old daily notes stay as they are for now and are cleaned at the end
of the project, so step 5 is no longer optional and has its own task list. The owner also agreed to
start step 1, new daily notes without separators and the marker.

## 2026-12-22 10:41 — Daily list released; the owner cleaned the daily notes by hand

PR #553 is merged and released as plugin 0.1.73: the daily list is a widget, and the template has no
```` ```tasks ```` block. The owner asked for `source` in the shared metadata, so the list shows
`🌱 <source>` too. After the deploy the MCP list for today returned 10 reminders and 0 parse errors.

The owner asked to update the project and prepare the next step. Survey through the MCP tools:

```
"```tasks", periodic/day:         "scannedFiles":961,"matchedFiles":0
"```tasks", senaevPersonalTools:  "scannedFiles":3963, 0 notes outside projects/
"# 2024-", "# 2025-", "# 2026-":  "matchedFiles":804,"totalHits":804
"Daily Note ⬆":                   "matchedFiles":33
reminders in periodic/:           "total":789, open 0, with a closed date 224, with a due date 0
"*-reminder:" properties:         "matchedFiles":0
```

The owner said in the chat that they already did the cleanup by hand: the ```` ```tasks ```` blocks are gone
(the checked notes were modified at 08:29 UTC). The survey shows what is left: separators, the marker,
date headings, blank lines, the 2024 headings and closed checkboxes. Nothing breaks because of them, so
the agent made the migration of old notes optional. The owner decides.

Findings that shape the next steps:

- The plugin applies the template on every change of a daily note without text, and a diary record needs
  the marker. So the code must learn the new format before the marker leaves any note.
- The reminder calendars take the day of a checkbox from its daily note. Moving the closed checkboxes
  out, as the plan said, would empty those calendars.

The agent also asked through node-shell to run a read-only script that counts the leftovers in each
note. The owner rejected it (`"completionReason":"user_rejected"`), so it did not run.

## 2026-12-22 07:59 — Diary files will contain only their text

The owner asked in the project chat to remove old Tasks blocks and their filters from the diary
files and move generated reminders, markers, and separators out of those files. This replaces the
original decision to leave the blocks in place. The owner said ordinary diary checkboxes have
already moved to diary tracking and asked to remove the blanket exclusion of diary checkboxes from
the reminder list. The plan now covers the migration and the shared filter change.

## 2026-12-19 — Review rounds 5–7, owner's decision on skipped recurring reminders

5. `errorMessage` duplicated senaev-utils `stringifyUnknownError`: removed. In Reading view a
   checkbox line that does not parse (`📅 2026-02-30`) was cancelled and never toggled: it is left
   to Obsidian now, as in Live Preview.
6. That check read `section.text` at the section-relative `data-line`, but the text is the whole
   note: it reads `section.lineStart + data-line` now.
7. No findings at 423a4e37; CI passed. Pre-release `0.0.0-pr518.366.1`.

The owner decided in the chat that skipping a recurring reminder does not add its next occurrence,
which is the current behavior.

## 2026-12-18 22:20 — PR #518, Codex review rounds 1–4

Every finding was accepted, answered and resolved:

1. `PRIORITY_EMOJI` was copied in the list: the shared export of `reminderLine.ts` is used. Helpers
   with three positional parameters take one object.
2. A renamed note or folder was not reindexed: `ReminderIndex.renamePath`. The Reading-view click
   listener stayed after an unload: registered through `MarkdownRenderChild.registerDomEvent`.
3. `renderItem`, `renderNoteLink` and `renderNoteCalendars` take one object.
4. The note date of the list and the day helpers of the modal are `DateString`.

Pre-release `0.0.0-pr518.362.1` holds rounds 1–3. CI passed at each push.

## 2026-12-18 21:56 — Plan steps 1–8 implemented, checks pass

All on branch `own-reminders-replace-tasks`, plugin version 0.1.42:

- senaev-utils `obsidianReminders/`: `reminderStatusChange.ts` (closing rules moved from
  obsidian-sync, and `changeReminderLineStatus`, which edits only the checkbox and the ✅/❌ day),
  `reminderLineEdit.ts` (the edit window's read and write), `splitReminderLine` in `reminderLine.ts`.
  The daily-note template has no ```` ```tasks ```` block.
- Plugin `src/reminders/`: index, checkbox clicks, three commands, edit window, daily list. The
  global API and `tasksPluginAdapter.ts` are removed; the calendars read the index.
- Decision (agent, while implementing): old daily notes show the list in place of their
  ```` ```tasks ```` block, because in notes from 2024 the block is under its own heading, far from
  the first `---`; newer notes show it above the first `---`. A ```` ```tasks ```` block in any other
  note shows nothing, which meets "hide it" and "the Tasks plugin note stops working".
- Decision (agent): the edit window refuses a line with a field it would drop (🛫 ⏳ ➕ 🏁 ⛔ 🆔);
  checkbox clicks and the toggle commands work on any reminder line, as they change nothing else.

`npm run simple-checks` at the root, and lint, typecheck, test and build of the plugin, pass.
Not tested in Obsidian yet: that is the owner's test from the PR pre-release, with the Tasks plugin
disabled first (both plugins register the ```` ```tasks ```` block language).

## 2026-12-18 21:43 — Project created, decisions from the owner

The owner asked, in the Claude Code chat, to create this project and to start the implementation.
Their decisions in the same chat:

- Hide the old ```` ```tasks ```` blocks; do not edit the 772 daily notes.
- Keep `tools/Obsidian/Obsidian Tasks Plugin.md` unchanged and unsupported.
- The only Tasks hotkey in use opens the create/edit window for the cursor line. Re-implement it,
  plus "toggle done" and "toggle cancelled"; no other commands. The owner sets the hotkeys.

Branch `own-reminders-replace-tasks`, one PR.

## 2026-12-15 — Survey of the current state

Read the plugin, senaev-utils and obsidian-sync code, and the vault through the MCP tools.
`obsidian-reminders_list` with `status: open`:

```
"total":49, ..., "parseErrors":{"count":0,"items":[]}
```

Without filters: `"total":1491`, `parseErrors` 0. A search for 🛫 ⏳ ➕ 🆔 ⛔ 🏁 ⌛ found them
only in prose, not in reminder lines, so the parser's supported fields cover every reminder.
A search for ```` ```tasks ```` found 773 files: `AGENTS.md`, 772 daily notes and
`tools/Obsidian/Obsidian Tasks Plugin.md`.
