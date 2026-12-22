# Replace the Obsidian Tasks plugin with Senaev Personal Tools

- [ ] Reminders work without the Tasks plugin, and daily-note files contain only the diary text

## Goal

The vault uses a small part of the [Obsidian Tasks](https://publish.obsidian.md/tasks) plugin. Replace
it with code in [`obsidian-personal-tools`](../../obsidian-personal-tools/) and
[`senaev-utils`](../../senaev-utils/), so that the owner controls the whole code and nothing else
is left. Then disable and remove the Tasks plugin.

What the owner uses and keeps:

- One date per reminder, 📅, the day from which the reminder shows in the daily note.
- Recurrence 🔁 (`every month`, `every 3 months`, `every 90 days when done`, …).
- Three statuses: open `[ ]`, done `[x]` with ✅ date, skipped (cancelled) `[-]` with ❌ date.
  Only done adds the next occurrence of a recurring reminder; skipped does not (owner's decision).
- Priority, all six levels (🔺 ⏫ 🔼 normal 🔽 ⏬).
- The reminder list of each daily note (the ```` ```tasks ```` block today).
- A window to create or edit a reminder, with a date typed in words ("next week",
  "15th of December", "next year") and the priority.

The reminder line format stays the same. The final diary migration moves reminders and generated
content out of daily-note files while preserving the diary text, reminder data, and tracking history.
Senaev Personal Tools renders the daily widgets independently of the stored text.

## Context

### What already exists (before this project)

- `senaev-utils/src/obsidianReminders/`, shared with the Obsidian MCP tools of obsidian-sync:
  - `reminderLine.ts`: reads a reminder line the way Tasks does, writes it back in Tasks' field order.
  - `reminderRecurrence.ts`: the next date of a recurring reminder, as Tasks computes it (`rrule`).
  - `dailyReminderList.ts`: the daily-note filter and sort.
- `obsidian-sync/src/vault-tools/tools/remindersUpdateCommand.ts`: closing a reminder sets the
  closed date; completing a recurring one adds the next occurrence on the line below.
- `obsidian-personal-tools/src/reminders/`: the global API `window.senaevPersonalTools` that the
  ```` ```tasks ```` blocks call (`filterRemindersForDaily`, `filterTasksForDaily`, `sortKeyForDaily`).
- `obsidian-personal-tools/src/noteCalendar/tasksPluginAdapter.ts`: the reminder calendars read
  Tasks' undocumented `getTasks()` and its cache-update event.

### Vault survey (2026-12-15 and 2026-12-18, through the Obsidian MCP tools)

- 1491 reminders, 49 open; 0 lines that the parser cannot read.
- No reminder uses 🛫 ⏳ ➕ 🆔 ⛔ 🏁; those emoji appear only in prose.
- One open reminder is nested (indented), the rest are top-level `- [ ]` lines.
- ```` ```tasks ```` blocks: 772 daily notes, the daily-note template, and
  `tools/Obsidian/Obsidian Tasks Plugin.md` (a priority list).
- `.obsidian/` is not readable through the MCP tools, so the Tasks settings were not read.

The 2026-12-20 follow-up checked 1493 reminders. All 209 due dates used 📅, and none of the task
lines used Tasks start dates, scheduled dates, created dates, IDs, dependencies, or on-completion actions.

### What depends on the Tasks plugin

| What | Where |
|---|---|
| ```` ```tasks ```` block of the daily-note template | `senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate.ts` |
| The same block in 772 daily notes | vault `periodic/day/` |
| Global filter and sort for those blocks | `obsidian-personal-tools/src/reminders/` |
| Reminder calendars | `obsidian-personal-tools/src/noteCalendar/tasksPluginAdapter.ts` |
| A click on a checkbox adds ✅/❌ and the next recurring reminder | Tasks |
| Create/edit window, typed dates | Tasks |
| Wording "Tasks plugin" | vault `AGENTS.md`, MCP tool descriptions in `senaev-utils/src/obsidianVaultTools/` |

## Decisions

- During the transition, old ```` ```tasks ```` blocks can stay in daily notes. The final migration
  deletes these blocks, including the legacy filter and sort expressions they contain.
- Ordinary diary checkboxes have moved to diary tracking. Real reminder lines found in diary notes
  are eligible for the daily list under the shared due date, status, and priority rules.
- `tools/Obsidian/Obsidian Tasks Plugin.md` stays as it is and is not supported: it stops working.
- Commands: only three, so that the owner sets hotkeys in Obsidian:
  1. create or edit the reminder on the cursor line (replaces Tasks' "Create or edit task");
  2. toggle done ↔ open;
  3. toggle cancelled (skipped) ↔ open.
- The next occurrence of a recurring reminder goes on the line below, as the MCP tools write it.
- A recurring reminder gets its next occurrence only when done, not when cancelled, as in Tasks
  and the MCP tools.

## Plan

The project ships in small PRs, each tested from its pre-release before the merge. The prototype
is in [PR #538](https://github.com/senaev/infra.senaev.com/pull/538/changes). The read-only daily list
starts in [PR #553](https://github.com/senaev/infra.senaev.com/pull/553/changes).

1. **senaev-utils**
   - Move the closing rules (closed date, next occurrence) from obsidian-sync into
     `obsidianReminders/`, so that the plugin and the MCP tools write the same lines.
   - A status change that edits only the checkbox and the ✅/❌ date of any reminder line, so that
     nothing else of the line can be lost.
   - Remove the ```` ```tasks ```` block from the daily-note template.
2. **Reminder index** in the plugin: every reminder of the vault, from Obsidian's metadata cache
   (list items with a checkbox) and the file text, read with `parseReminderLine`. Replaces
   `getTasks()` for the calendars.
3. **Checkbox clicks** in Live Preview and Reading view: open → done, done → open,
   cancelled → open, with the dates and the next occurrence.
4. **Commands** as decided above.
5. **Edit window**: description, priority, date in words (parsed with `chrono-node`, as Tasks does,
   with the resolved date shown), recurrence (validated), status. It keeps the original list
   prefix and block link when it saves the reminder.
6. **Daily reminder list**: the same filter and sort, a checkbox, the description with links,
   priority, recurrence, date, a link to the note and an edit button. In notes made with the Tasks
   plugin it takes the place of their ```` ```tasks ```` block; in newer notes it is above the first
   `---` of the body, where the template had the block.
7. [ ] **Migrate daily notes to diary text only** once the native widgets and reminder list are ready.
   - Remove the blanket `periodic/` exclusion from the shared daily reminder filter so valid
     reminders in diaries can appear in both Obsidian and the MCP daily list.
   - Give the reminder list and diary widgets positions that work without body separators or
     markers. Update the shared template and diary writer so a new entry goes at the end of the
     diary text without requiring the diary insertion marker.
   - Migrate existing diary reminders and any generated tracking data to their own storage.
     Preserve reminder fields, tracking history, and the original diary text.
   - Remove legacy ```` ```tasks ```` blocks and their filters and sort expressions, the diary insertion
     marker, generated section separators, and other generated scaffolding from existing daily
     notes and their template.
8. Once diary queries are gone, remove the legacy global API `window.senaevPersonalTools` and finish
   updating `obsidian-personal-tools/AGENTS.md` and `README.md`.
9. After the migration, delete the Tasks plugin in Obsidian (owner) and update the vault `AGENTS.md`
   (it still describes `window.senaevPersonalTools` and the ```` ```tasks ```` query). The MCP tool
   descriptions call the line format "the emoji format of the Obsidian Tasks plugin", which stays true.

## Verification

Test the PR pre-releases on desktop and mobile. Disable the Tasks plugin before testing a
pre-release that also handles ```` ```tasks ```` blocks.

- Today's daily note shows the same reminders, in the same order, as the MCP tool
  `obsidian-reminders_list` with `dailyNote: today`; a past note shows the reminders closed that day.
- A checkbox click in a note, and in the daily list, writes `[x] … ✅ <today>`; a second click
  removes them. A recurring reminder gets its next line below with the next date.
- The three commands work on the cursor line; the edit window parses "next week",
  "15th of December", "next year".
- A new daily note and a migrated daily note both contain only the diary text. Diary entries append
  in order, and widgets show the same reminder and tracking history without generated markers or
  separators in the files.
- A valid reminder kept in a diary test note can appear under the normal filter rules in Reading
  view and in `obsidian-reminders_list`. Diary tracking entries stay in their own widgets.
- The reminder calendars draw without "Waiting for the Tasks plugin…".
