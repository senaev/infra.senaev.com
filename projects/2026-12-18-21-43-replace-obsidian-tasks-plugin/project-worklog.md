# Worklog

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
