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
- The reminder list of each daily note, drawn by the plugin (before: a ```` ```tasks ```` block).
- A window to create or edit a reminder, with a date typed in words ("next week",
  "15th of December", "next year") and the priority.

The reminder line format stays the same. New daily notes store only their
properties and the diary text. Senaev Personal Tools renders the daily widgets independently of the stored text.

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

### Vault survey after the cleanup by hand (2026-12-22, through the Obsidian MCP tools)

- No note has a ```` ```tasks ```` block any more, and none calls `window.senaevPersonalTools`: the
  owner removed the 772 blocks from the daily notes by hand on 2026-12-22.
- Daily notes have 789 checkboxes, all closed and without a due date; 224 have a ✅/❌ date.
- What is left of the templates in daily notes: a `# YYYY-MM-DD` heading in 804 notes, the
  `⬆️ Daily Note ⬆️` marker in 33, `---` separators, blank lines, and in 2024 notes the headings
  `## Start`, `## What happened`, `## Things`, `## Tasks`, `## End`.
- No note has a `morning-reminder`, `day-reminder` or `evening-reminder` property, so the template
  writes no checkboxes any more. Diary tracking is in the frontmatter.

### What still depends on the old format

| What | Where |
|---|---|
| Reminder calendars take the day of a checkbox from the daily note it is in (20 notes show one) | `senaev-utils/src/obsidianCalendar/noteCalendar.ts` |

## Decisions

- Daily notes end up with the diary text only (owner, 2026-12-22). The owner
  removed the old ```` ```tasks ```` blocks by hand.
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

- Old daily notes lose only what the templates left: the date heading, the marker, `---` separators at
  the start and end, repeated separators and blank lines, the 2024 headings, and navigation lines. The
  properties, all diary text, the 789 checkboxes and single separators between pieces of text stay
  (owner, 2026-12-22).

## Plan

The project ships in small PRs, each tested from its pre-release before the merge.

Done:

- [x] Shared status rules, checkbox clicks in Live Preview and Reading view, the three commands and the
  edit window (#539, #544, #546, #550, #551, #552)
- [x] Reminder index and calendars without the Tasks plugin (#540)
- [x] Daily reminder list as a widget, no ```` ```tasks ```` block in the template (#553, plugin 0.1.73)
- [x] New daily notes without separators and the marker (#560, plugin 0.1.74): only the empty tracking
  properties, added when the note is created. A diary record goes at the end of the note. The
  `*-reminder` checkboxes are gone from the template.
- [x] Reminders written in daily notes are in the daily list too (#561, plugin 0.1.75). A past daily note then
  also lists the diary checkboxes with a ✅/❌ date closed on its day.
- [x] The global API `window.senaevPersonalTools` for the ```` ```tasks ```` blocks is removed (#562, plugin 0.1.76)
- [x] The vault `AGENTS.md` no longer links to the Tasks documentation for the reminder syntax
- [x] Old daily notes are cleaned of everything the templates left, with a backup before each run (see the
  worklog, 2026-12-22 12:33 to 13:46)

- [x] The Tasks plugin is deleted in Obsidian (owner, 2026-12-22)

Next, in this order. The first two were in the original PR
([#538](https://github.com/senaev/infra.senaev.com/pull/538/changes), still open) and are not on `main`:
the daily list shipped read-only (#553).

1. [ ] **Checkbox in the daily reminder list.** A click closes the reminder in its own note with ✅ today,
   or reopens a closed one; Command- or Option-click toggles cancelled, as in the notes (#550, #551). A
   recurring reminder gets its next line. If the line changed meanwhile, nothing is written and a
   notice says so. Closed reminders look closed (muted, struck through).
2. [ ] **Edit button in the daily reminder list.** It opens the same window as "Create or edit reminder"
   for a reminder of another note. The window can save only to the open editor now, so it must also save
   to a file, with the same check that the line did not change. On a phone, which has no modifier
   click, this is also the way to cancel a reminder from the list.
3. [ ] **Checkboxes in callouts and embedded notes.** The plugin leaves these clicks to Obsidian, which
   writes `[x]` without the ✅ date and without the next occurrence. Check in Obsidian, then decide with
   the owner: support them or leave them.
4. [ ] **Remove what is left of the Tasks plugin in the code:** the `.plugin-tasks-list-item` check in
   `registerReminderCheckboxClicks.ts`.
5. [ ] **Test on desktop and phone** (owner) by the list in Verification. The PRs left these checks open.
6. [ ] **Close PR #538** as replaced by the small PRs, once steps 1 and 2 are merged.

## Verification

Test the PR pre-releases on desktop and mobile.

- Today's daily note shows the same reminders, in the same order, as the MCP tool
  `obsidian-reminders_list` with `dailyNote: today`; a past note shows the reminders closed that day.
- A checkbox click in a note, and in the daily list, writes `[x] … ✅ <today>`; a second click
  removes them. A recurring reminder gets its next line below with the next date.
- The edit button in the daily list changes the reminder in its own note.
- The three commands work on the cursor line; the edit window parses "next week",
  "15th of December", "next year".
- A new daily note contains only its properties and the diary text. Diary entries append
  in order, and widgets show the same reminder and tracking history without generated markers or
  separators in the files.
- A valid reminder kept in a diary test note can appear under the normal filter rules in Reading
  view and in `obsidian-reminders_list`. Diary tracking entries stay in their own widgets.
- The reminder calendars draw without "Waiting for the Tasks plugin…".
