# AGENTS

Obsidian plugin **Senaev Personal Tools** (`id: senaev-personal-tools`) for the personal vault,
on desktop and mobile (`isDesktopOnly: false`: no Node or Electron APIs). Entry point `src/main.ts`;
keep it to the plugin lifecycle and put each feature in its own folder under `src/`.

## Features

- `src/dailyNote/`: header and footer widgets (date, navigation, milestones) in `periodic/day/YYYY-MM-DD.md` notes.
- `registerDailyNoteCreation.ts`: fills a new daily note from the template in senaev-utils (`src/obsidianDailyNotes/`), which obsidian-sync uses too. It writes only the empty tracking properties, only into a blank note, through `Vault.process`. Never change a note with content.
- `src/milestones/`: birthdays and holidays from note properties. The rules are data in `senaev-utils/src/obsidianMilestones/milestones.json` (bundled at build time); calculated dates are RRULEs, tested against `rule-test-vectors.json`.
- `src/noteCalendar/`: heatmap calendars for notes with `reminders-calendar: true` or `mentions-calendar: true`. The logic is in `senaev-utils/src/obsidianCalendar/`. The reminder calendars read daily notes from `src/reminders/vaultRemindersIndex.ts`.
- `src/headingSync/`: renames a note after its first H1 and adds a missing H1. It never overwrites a file and never changes an existing H1.
- `src/diaryScores/`: diary scores, numbers that daily notes keep in frontmatter. A note with `diary_tracking-score: <name>` defines one, a whole number from 0 to 10 kept in the daily note property `diary_tracking-<person>-<name>`, optionally with `diary_tracking-order` and `diary_tracking-higher_is_better` (rules in `senaev-utils/src/obsidianDailyNotes/diaryScores.ts`); the daily note footer shows a selector for each score that its frontmatter has, set or empty, before the milestones, colored along a gradient from dark red (worst) through yellow to dark green (best) (`senaev-utils/src/obsidianDailyNotes/diaryScoreColor.ts`); each value has the description from the `| value | description |` table of the score note as its tooltip. A new daily note starts with an empty property for each score (`dailyNoteTemplate.ts`); clearing a value leaves the property empty.
- `src/diaryChecks/`: diary checks, the morning, day and evening habits that daily notes keep in frontmatter (`true` done, `false` cancelled, empty not marked). A note with `diary_tracking-check: <name>` and `diary_tracking-section: morning|day|evening` defines one, kept in the daily note property `diary_tracking-<person>-<name>`, optionally with `diary_tracking-order`, `diary_tracking-schedule` (an RRULE), `diary_tracking-label` and `diary_tracking-heading` (the settings shared by checks and scores, `diaryTrackingSettings.ts`) (rules in `senaev-utils/src/obsidianDailyNotes/diaryChecks.ts`); a schedule with `UNTIL` stops a habit. A daily note shows only the habits its frontmatter has: morning ones before the daily reminder list, day ones immediately after it in the header, and evening ones at the start of the footer. A new daily note starts with an empty property for each habit that its schedule expects that day, instead of the checkboxes of its note (`dailyNoteTemplate.ts`). The reminder calendar of a habit note also reads the habit from daily note frontmatter.
- `src/weekNavbar/`: in place of the title of a daily note, the days of its week from Monday to Sunday, between the Sunday before it and the Monday after it, with a yellow dot in the corner of a day whose note has an open task or an unmarked diary check. A click opens the day, creating a missing note; « and » show the week before or after without opening a note. It replaces the external Daily Note Navbar plugin and has no settings.
- `src/commands/`: editor and link commands.
- `src/reminders/`: vault reminder index, daily reminder list, and checkbox handling in the list, Live Preview and Reading view. The list is part of the daily note header in Reading view, Live Preview, and Source mode. Clicking a reminder checkbox completes an open reminder or reopens a closed one. Command-click or Option-click toggles cancellation. The edit button of the list opens the same window as the command. The list changes the reminder in its own note, and writes nothing when the line there has changed. The checkbox and status commands share the closing rules and recurring reminder placement.
- `src/sync/`: our own sync of the vault with a server, off by default. The engine is in `senaev-utils/src/obsidianSync/` (read its `README.md`); here are only the parts that use Obsidian. It has no settings: it is on in a vault that has the token in the keychain of Obsidian, never in `data.json`.

Flags in frontmatter (`milestones-hidden`, the calendar flags) count only as the YAML boolean `true`.

Each tracking definition lists its people in `diary_tracking-people`. Check and score IDs share one namespace.

New frontmatter properties join the words of a part with `_` and the parts with `-`, as the MCP tool names do (`diary_tracking-senaev-call_mom`); a name inside such a property has no `-`.

## Rules

- Never change the plugin `id` or command IDs.
- Register every listener with the `this.register*` helpers, so unload leaves nothing behind.
- No telemetry, and no network calls except to our sync server.
- senaev-utils is linked by path (`file:../senaev-utils`): a change there is in the next build.
- A daily note widget writes the frontmatter with `processFrontMatterFromWidget`
  (`src/dailyNote/processFrontMatterFromWidget.ts`), or the editor scrolls to the cursor after a tap.
- Write edited reminders with `serializeReminder` to apply the default field order and spacing.
  Preserve unchanged reminder data, including indentation and block IDs.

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
