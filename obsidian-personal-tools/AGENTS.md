# AGENTS

Obsidian plugin **Senaev Personal Tools** (`id: senaev-personal-tools`) for the personal vault,
on desktop and mobile (`isDesktopOnly: false`: no Node or Electron APIs). Entry point `src/main.ts`;
keep it to the plugin lifecycle and put each feature in its own folder under `src/`.

## Features

- `src/dailyNote/`: header and footer widgets (date, navigation, milestones) in `periodic/day/YYYY-MM-DD.md` notes.
- `registerDailyNoteCreation.ts`: fills a new daily note from the template in senaev-utils (`src/obsidianDailyNotes/`), which obsidian-sync uses too. It writes only into an empty or frontmatter-only note, through `Vault.process`. Never change a note with content.
- `src/milestones/`: birthdays and holidays from note properties. The rules are data in `senaev-utils/src/obsidianMilestones/milestones.json` (bundled at build time); calculated dates are RRULEs, tested against `rule-test-vectors.json`.
- `src/reminders/`: reminders without the Obsidian Tasks plugin, which it replaces. A reminder is a checkbox line in the Tasks emoji format (rules in `senaev-utils/src/obsidianReminders/`, shared with the Obsidian MCP tools); the owner uses only priority, 📅 date, 🔁 recurrence and the statuses open, done ✅ and skipped (cancelled) ❌.
    - `reminderIndex.ts`: every reminder of the vault, from the metadata cache.
    - `checkboxClicks.ts`: a checkbox click in Live Preview or Reading view writes the ✅/❌ day and the next occurrence of a recurring reminder (on the line below), changing nothing else of the line.
    - `reminderCommands.ts`: three commands, which the owner gives hotkeys: create or edit the reminder of the cursor line (`reminderModal.ts`, a date in words is read by `chrono-node`), toggle done, toggle skipped. No other reminder commands.
    - `registerDailyReminderList.ts`: the reminder list of a daily note (filter and sort in `senaev-utils/src/obsidianReminders/dailyReminderList.ts`). Notes made with the Tasks plugin show it in place of their ```` ```tasks ```` block; newer notes, above the first `---` of the body. A ```` ```tasks ```` block in any other note shows nothing.
- `src/noteCalendar/`: heatmap calendars for notes with `reminders-calendar: true` or `mentions-calendar: true`. The logic is in `senaev-utils/src/obsidianCalendar/`; the reminders come from `src/reminders/reminderIndex.ts`.
- `src/headingSync/`: renames a note after its first H1 and adds a missing H1. It never overwrites a file and never changes an existing H1.
- `src/diaryScores/`: diary scores, numbers that daily notes keep in frontmatter. A note with `diary_score: <name>` defines one, a whole number from 0 to 10 kept in the daily note property `diary_score-<name>`, optionally with `diary_score-order` and `diary_score-higher_is_better` (rules in `senaev-utils/src/obsidianDailyNotes/diaryScores.ts`); the daily note footer shows a selector for each score that its frontmatter has, set or empty, before the milestones, colored along a gradient from dark red (worst) through yellow to dark green (best) (`senaev-utils/src/obsidianDailyNotes/diaryScoreColor.ts`); each value has the description from the `| value | description |` table of the score note as its tooltip. A new daily note starts with an empty property for each score (`dailyNoteTemplate.ts`); clearing a value leaves the property empty.
- `src/diaryChecks/`: diary checks, the morning, day and evening habits that daily notes keep in frontmatter (`true` done, `false` skipped, empty not marked). A note with `diary_check: <name>` and `diary_check-section: morning|day|evening` defines one, kept in the daily note property `diary_check-<name>`, optionally with `diary_check-order`, `diary_check-schedule` (an RRULE, as `day-reminder-schedule`), `diary_check-label` and `diary_check-heading` (rules in `senaev-utils/src/obsidianDailyNotes/diaryChecks.ts`); a schedule with `UNTIL` stops a habit. A daily note shows only the habits its frontmatter has: morning ones at the end of the header, day ones below the first `---` of the body (in the header when there is none), evening ones at the start of the footer. A new daily note starts with an empty property for each habit that its schedule expects that day, instead of the checkboxes of its note (`dailyNoteTemplate.ts`). The reminder calendar of a habit note also reads the habit from daily note frontmatter.
- `src/weekNavbar/`: in place of the title of a daily note, the days of its week from Monday to Sunday, between the Sunday before it and the Monday after it, with a yellow dot in the corner of a day whose note has an open task or an unmarked diary check. A click opens the day, creating a missing note; « and » show the week before or after without opening a note. It replaces the external Daily Note Navbar plugin and has no settings.
- `src/commands/`: editor and link commands.

Flags in frontmatter (`milestones-hidden`, the calendar flags) count only as the YAML boolean `true`.

New frontmatter properties join the words of a part with `_` and the parts with `-`, as the MCP tool names do (`diary_check-call_mom`); a name inside such a property has no `-`.

## Rules

- Never change the plugin `id` or command IDs.
- Register every listener with the `this.register*` helpers, so unload leaves nothing behind.
- No network calls and no telemetry.
- senaev-utils is linked by path (`file:../senaev-utils`): a change there is in the next build.

## Checks

From `obsidian-personal-tools/`: `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`,
`npm run build` (output in `dist/`). Tests are `src/**/*.test.ts` on `node:test`; a module that
imports a value from `obsidian` cannot run in tests, so pass stubs of `App` instead.

## Versioning and release

- Every change to the plugin bumps the patch version in the same PR: `npm version patch --no-git-tag-version` (updates `manifest.json`, `package.json`, `package-lock.json` and `versions.json`).
- Never create a release or a tag by hand. `.github/workflows/obsidian-personal-tools.yml` makes all of them.
- The user tests every change before the merge, from a pre-release of the PR:
    1. Open the PR from a branch of this repository (not a fork), with the version bump.
    2. Each push publishes the pre-release `0.0.0-pr<PR>.<run>.<attempt>` and posts it to Telegram. BRAT **Latest version** installs the highest semver release, pre-releases included, so the `0.0.0` keeps PR builds below every stable release. It deletes the older pre-releases of the PR; the last one stays after the PR closes. No pre-release is made when a stable release of `<version>` exists (bump the version).
    3. When the job is done, give the user the tag (`gh release list --repo senaev/infra.senaev.com --limit 10`) and these steps: in the BRAT settings, edit **Senaev Personal Tools**, select the tag, and update. After the test, select **Latest version** again.
    4. After each new push, give the user the new tag.
- Merge only with the user's approval, after the test. The merge publishes the stable `<version>` release.
