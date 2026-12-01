# AGENTS

## Daily-note creation

The daily-note template lives in the `senaev-utils` npm package
(`src/obsidianDailyNotes/dailyNoteTemplate.ts` in infra.senaev.com), shared with obsidian-sync,
which creates a missing daily note the same way before it writes a diary record into it. It
renders reminders from vault note properties alongside the Tasks query and the
`⬆️ Daily Note ⬆️` line, above which diary records are inserted. Use
`morning-reminder`, `day-reminder`, or `evening-reminder` for checkbox text. The matching
`*-reminder-order` property sets ascending numeric order. A daytime reminder can specify an
RRULE in `day-reminder-schedule`. The daily note filename supplies the calendar date.
The matching `*-reminder-heading` property links the reminder to a heading of its note, and is a
template: `{{day}}` is the date of the daily note. With `day-reminder: Work achievements` and
`day-reminder-heading: "{{day}}"`, the note of 2026-11-25 gets
`- [ ] [[Work achievements#2026-11-25|Work achievements]]`. An unknown macro, or a heading with
`#`, `|`, `^`, `[`, `]` or braces, skips the reminder and logs a warning.
Header/footer widgets remain separate. To change the
template, change senaev-utils, wait for the `ci` release, and update the exact version in
`package.json`, as for the reminder rules below.

There is no template file: `_templates/Daily note template.md` was deleted.
`registerDailyNoteCreation.ts` handles vault create/modify/rename and workspace file-open
events after layout readiness, so direct file creation, calendar/Periodic Notes actions, full-path
links, untitled-note renaming and opening notes synced from another device all work.
Only direct `periodic/day/YYYY-MM-DD.md` files with real calendar dates qualify. Clicking an
unresolved `[[YYYY-MM-DD]]` link creates the note in the vault root, so a newly created blank
root `YYYY-MM-DD.md` is moved into this folder with FileManager, and the rename event then
initializes it. A root note with content, or one whose target already exists, is not moved.
A date-named note created in any other folder must be moved by hand. No whole-vault startup scan occurs.
The active note is checked once at layout readiness.

Initialization fills whitespace-only files and frontmatter-only files, preserving frontmatter.
Any other content, including existing body text and checked reminders, is left unchanged. Opening an
old empty daily note intentionally initializes it. A nonempty note is never regenerated on rename.
`Vault.process` atomically rechecks content before writing; a preliminary read avoids no-op modify
loops. Per-file jobs serialize overlapping events and recheck changes received during a write.
Unload cancels pending work; failed work can be retried by reopening the note.

The command **Senaev Personal Tools: Open or create today’s daily note** works without Periodic
Notes and creates missing folders. Existing Periodic Notes commands and shortcuts keep working.
The old Templater daily folder rule and `dailyBody.js` are removed. Templater stays enabled for
manual insertion of the three static interview templates; their migration is a separate change.
The manifest requires Obsidian 1.4.0 for the atomic processing and folder APIs.

Validation: run lint, typecheck, tests and build. The template itself is tested in senaev-utils,
against fixtures captured from the retired template/script. For manual desktop
and mobile QA, create a daily note via Periodic Notes/calendar, a full-path link, file explorer,
rename/move, and the personal command; reopen it and check that reminder completion persists.
Also open a synced note with diary content and verify that it is untouched.


## Features

- **Daily note widgets** (`src/dailyNote/`) — injects a header (date heading → nav row → milestones) and a footer (milestones → nav row) into every `periodic/day/YYYY-MM-DD` note, in both Reading view and Live Preview. Needs no markup in the note itself. The milestones logic lives in `src/milestones/`.
- **Note calendars** (`src/noteCalendar/`) — a heatmap calendar at the top of a note whose frontmatter has `reminders-calendar: true` or `mentions-calendar: true`. See below.
- **Global API for the Tasks plugin** (`src/reminders/`) — see below.
- **Commands** (`src/commands/`) — *Copy public link*, plus three that act on the editor selection: *Copy text to public*, *Search selection in Google*, *Translate selection in Google Translate*. *Open work achievements* opens the `Work achievements` note, resolved like a wiki-link. The last three flatten wiki-links first via `src/utils/stripWikiLinks.ts`, because `[[...]]` syntax is meaningless outside the vault.

## Milestones — `src/milestones/`

Milestone types are data, not code. The JSON files are written for external code as well, so that code collecting milestones for a date can read the same rules as the plugin. The plugin and Obsidian Sync consume the config in `senaev-utils/src/obsidianMilestones/`.

| File | Purpose |
| --- | --- |
| `milestones.ts` | collects the milestones for a daily note's date and the day after it |
| `milestoneTypes.ts` | reads `milestones.json` and fills templates |
| `milestoneRule.ts` | evaluates calculated dates (RRULE) |
| `calendarDay.ts` | the `CalendarDay` type |
| `senaev-utils/src/obsidianMilestones/milestones.json` | the config: types in display order, the hidden property, the tomorrow emoji, the first year with a known age |
| `senaev-utils/src/obsidianMilestones/milestones.schema.json` | JSON Schema for the config; every field is described there |
| `rule-test-vectors.json` | expected dates for calculated rules, which every consumer should test against |

The plugin bundles `milestones.json` at build time, so an edit there needs `npm run build`. Adding a type needs no change to any `.ts` file:

```json
{
	"property": "birthday",
	"emoji": "🥳",
	"template": "{{FILENAME}} birthday {{AGE}} {{EMOJI}}"
}
```

`types` is an array rather than an object keyed by property, so display order does not depend on how a consumer's JSON parser orders keys.

Every note carrying `property` is scanned, and a milestone is shown when the day and month match the daily note's date or the day after it. The year is ignored for matching and used only for `{{AGE}}`.

### Calculated dates — `ruleProperty`

A type with `ruleProperty` (only `holiday`, as `holiday-rule`) also accepts a date that must be calculated, written as an RFC 5545 RRULE in the note:

```yaml
---
holiday-rule: FREQ=YEARLY;BYMONTH=11;BYDAY=-1SU
---
```

The rule lives in the note, like a fixed date, so a new calculated holiday is just a new note. RRULE was chosen over a readable custom syntax because every language has a library for it, so external code does not need its own parser. See `src/milestones/milestoneRule.ts` (uses the `rrule` package, which grew `main.js` from ~11 KB to ~57 KB). Conventions:

- The rule is evaluated as if `DTSTART` were 1 January of the requested year, 00:00 UTC. `FREQ` is required; `DTSTART` and `COUNT` are rejected, because they would mean something different under that convention.
- An invalid rule never matches and logs a console warning.
- A calculated milestone has no `{{AGE}}`.
- Easter-based dates are not expressible in standard RRULE.

`_wiki/milestones/Mother's Day.md` uses this; it was hard-coded before.

Placeholders (see `renderMilestoneTemplate` in `src/milestones/milestoneTypes.ts`):

| Placeholder | Value |
| --- | --- |
| `{{FILENAME}}` | note name without the extension, e.g. `@mom` |
| `{{AGE}}` | years since the date in parentheses, e.g. `(62)`; empty when the year is ≤1900 |
| `{{EMOJI}}` | the type's `emoji`, or `🔜` when the milestone is tomorrow's |

`{{AGE}}` is empty for a placeholder year such as `0001-12-31`, which the vault uses for dates that recur without a known start. Whitespace runs are collapsed and the result trimmed after substitution, so an empty placeholder leaves neither a double space nor a dangling gap, and a template can be spaced the way it reads best. Deliberate whitespace (a double space, a non-breaking space) does not survive.

Two consequences of the emoji living inside the template:

- It is part of the link text, so clicking it opens the note. It used to sit in its own span outside the link.
- `🔜` replaces the type's emoji for tomorrow's milestones rather than being appended, keeping one emoji per line.

### Hiding a note's milestones — `milestones-hidden`

A note with `milestones-hidden: true` (the config's `hiddenProperty`) in its frontmatter shows none of its milestones, today's or tomorrow's, fixed or calculated. The note keeps its dates; only the widget skips it.

Only the YAML boolean `true` hides. Any other value — `false`, the quoted string `"true"`, `yes`, `1` — is ignored, so a typo shows the milestone instead of silently hiding it.

## Note calendars — `src/noteCalendar/`

A note with `reminders-calendar: true` shows a calendar of the reminders that link to it, and one with `mentions-calendar: true` shows the daily notes that link to it. Both flags may be set; the reminders calendar comes first. Only the YAML boolean `true` counts, as for `milestones-hidden`. The calendar replaces the `dataviewjs` blocks that called `_scripts/dataview/fileTasksStatistics.js` and `fileMentionsStatistics.js`; it needs neither Dataview nor Heatmap Tracker.

- **What counts.** A reminder counts when its text has a wiki-link that opens the note (`[[Note]]`, `[[Note#heading]]`, `[[Note|alias]]` or a path such as `[[work/Calendar|…]]`, which the daily-note template writes when two notes share a name). The link is resolved with `metadataCache.getFirstLinkpathDest` from the daily note that holds it, so a same-named note elsewhere does not match. A reminder counts only when it lives in `periodic/day/YYYY-MM-DD.md`: that file name is its day. A reminder in any other file has no day and is ignored everywhere, totals included. The old script counted it in the totals but drew no cell for it. A mention is a daily note whose `metadataCache.resolvedLinks` entry has the note as a target.
- **Display.** Compact by default: a low header row with the year switcher (`◀ 2026 ▶`) on the left and the `⋯` button on the right, and the 12 months of the newest year, weeks starting on Monday, months named above their middle, and nothing else. The header and the years share one box (`senaev-calendar-box`), centred and as wide as the widest year of the note in compact and expanded view alike (`sizeBox` sets `--senaev-calendar-columns` and `--senaev-calendar-cell-gaps` from `countGridColumns`, the CSS turns them into a width, capped at the width of the note). The year switcher and `⋯` therefore sit above the left and right corners of the grid, not of the note, and do not move when the calendar expands. The months are centred inside the box when a year is narrower than the widest one, and scroll from the left when the grid is wider than the note (auto margins on the first and last month: `justify-content: center` would cut the left side off). A month that follows one ending on the last row of its week (a Sunday) is moved one column away (`separated` in `buildYearGrid`), so the two do not touch; other months are spaced like neighbouring cells. `⋯` opens the full view: the header row stays exactly where it is, only the year switcher is not drawn, and below it come an `OVERALL` row on the left with the overall totals (with emoji), like the row of a year, then every year, newest first, each headed by its totals. There is no note name and there are no weekday names. `⋯` again closes it. The year and the open state are kept per note and kind, with the scroll position, in module-level maps in `renderCalendar.ts`, so a refresh does not reset them (they reset when Obsidian restarts). A cell links to the daily note. A day with several reminders takes the colour of the first kind present in the order open, cancelled, done, so open work shows through; the tooltip lists all counts. Colours are CSS variables in `styles.css`; open is the theme's text colour, so it reads on light and dark themes.
- **Where the code is.** The logic that needs no Obsidian lives in `senaev-utils/src/obsidianCalendar/` (`noteCalendar.ts`: which reminders and mentions count; `calendarModel.ts`: grouping by day and year; `calendarGrid.ts`: the month grid), with tests, because it is plain data in and out. The plugin has the rest: `tasksPluginAdapter.ts` is the only file that reads the Tasks plugin (`getTasks()`, which is not a documented API, and its `obsidian-tasks-plugin:cache-update` event), `renderCalendar.ts` draws the DOM, and `registerNoteCalendars.ts` mounts it. The CodeMirror and Reading-view mounting stays here because senaev-utils has no Obsidian dependency.
- **Mounting** copies the daily-note widgets: a block widget from a `StateField` in Live Preview and Source mode, and a sibling of the rendered note in Reading view. Metadata changes, the Tasks cache update and layout events refresh it, batched in 300 ms. A refresh bumps a revision that the editor widget compares in `eq`, then dispatches an empty transaction, so a flag typed into the frontmatter shows up at once.
- **No Tasks plugin.** Until it has loaded, the reminders calendar says it is waiting, and the cache-update event draws it again.

## Global API — `window.senaevPersonalTools`

The Tasks plugin evaluates `filter by function` / `sort by function` expressions as plain JavaScript, so it can only reach plugin code through a global. `registerRemindersGlobals` publishes one on load and deletes it on unload.

The vault calls every checkbox line a *reminder*. The Tasks plugin still calls it a task: it passes each line to the functions as `task`, with fields such as `task.dueDate`, so those names stay.

Daily notes call it like this:

```tasks
filter by function window.senaevPersonalTools.filterRemindersForDaily({task, query})
sort by function window.senaevPersonalTools.sortKeyForDaily({task})
```

The rules themselves live in the `senaev-utils` npm package (`src/obsidianReminders/dailyReminderList.ts` in the infra.senaev.com repo): `isReminderInDailyNote`, `isActiveDailyDate` and `getReminderSortKey`. The Obsidian MCP tools use the same code, so ChatGPT sees the same daily list. `filterRemindersForDaily.ts` and `sortKeyForDaily.ts` here only convert the Tasks plugin `task` object (moment dates, priority names, 0-based line) to plain data. To change a rule, change senaev-utils, wait for the `ci` release, and update the exact version in `package.json`.

`filterRemindersForDaily` splits daily notes into two roles:

- A **closed** reminder (done or cancelled) is listed on the note for the day it was closed on, so every past note stays a record of what was finished that day.
- **Open** reminders are listed only on the *active* note, and only when their date is on or before the note's date, or undated and of normal-or-higher priority.

Reminders inside `periodic/` are always excluded so daily notes never echo each other.

`isActiveDailyDate` (senaev-utils) picks the active note: today and any future date (`noteDate >= today`). A past note never becomes active, even when today's note does not exist yet. Until 2026-10-27 the latest existing note took over in that case. `isActiveDailyDateFromToday` calls it with today's local date. `YYYY-MM-DD` compares chronologically as a plain string, so no date parsing is needed. A note whose name is not a date counts as active.

Without this scoping every past note repeats the whole open backlog, which is what made 600+ notes render the same list.

The check needs no vault scan and no cache. Today's date is read fresh on each call, so midnight needs no invalidation. A past note already open on screen keeps its old list until the Tasks plugin re-renders it, which reopening the note always does.

`sortKeyForDaily` orders by priority (highest first), then file path, then line, so reminders keep their order in the note. (Until 2026-10-17 it was file name, then description.) All three tiers are packed into one `|`-separated string because the Tasks plugin accepts only a single scalar per `sort by function` and throws when two keys have different types — it has no hook for a real comparator, so a plugin cannot supply one. Details that matter if you change it:

- Priority leads as a single digit (`0` Highest … `5` Lowest), so plain ascending order already means highest-priority-first.
- `|` is the separator because Obsidian forbids it in file names, keeping the path tier unambiguous, and because it is ordinary punctuation. A control character would be wrong here: the comparator calls `localeCompare` without `ignorePunctuation`, and control characters are collated away entirely.
- The comparator uses `numeric: true`, so digit runs sort naturally (line `2` before line `10`) rather than lexicographically. This is not configurable from a note. senaev-utils' `compareReminderSortKeys` does the same comparison.

Renaming a function of this global is a breaking change: about 750 daily notes call it by name. That is why `filterTasksForDaily`, the name before 2026-11-24, stays as an alias of `filterRemindersForDaily`; the daily-note template in senaev-utils writes the new name.

## Build

Run from `obsidian-personal-tools/`.

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

Build output goes to `dist/`. GitHub Actions runs the plugin’s own lint, type checks,
tests, and production build before publishing a release. Keep generated files out of Git.

## Tests

Tests live next to the code they cover as `src/**/*.test.ts`, and use Node's built-in runner (`node:test` + `node:assert/strict`) — no test framework is installed.

`esbuild.tests.mjs` bundles each test into `tests-dist/` (git-ignored) before the runner starts, because the sources use extensionless imports that Node cannot resolve and some import JSON from `src/milestones/`. It clears `tests-dist/` first, so a deleted test cannot keep passing or failing from a stale bundle. The output directory is passed to Node as a quoted glob, since a bare directory argument is loaded as a module instead of being searched.

Only modules free of an Obsidian runtime import can be tested: the `obsidian` package ships types alone, so a module that imports a value from it cannot load outside Obsidian. `milestones.ts` qualifies because it uses `App` as a type only. Where a module does need `App`, tests pass a stub exposing just `vault.getMarkdownFiles` and `metadataCache.getFileCache`.

Calculated rules (`milestoneRule.test.ts`) are checked against every entry of `src/milestones/rule-test-vectors.json`: each real day of the vector's year is generated from a `Date`, and the days the rule matches must equal the expected list exactly. The last Sunday of November is also swept across 1990–2060: exactly one match per year, always a November Sunday between the 24th and the 30th. Days are generated rather than enumerated, so no invented day such as November 31st can roll over into December.

## Project overview

- Target: Obsidian Community Plugin (TypeScript → bundled JavaScript).
- Entry point: `src/main.ts` compiled to `main.js` and loaded by Obsidian.
- Required release artifacts: `main.js`, `manifest.json`, and optional `styles.css`.

## Environment & tooling

- Node.js: use current LTS (Node 18+ recommended).
- **Package manager: npm** (required for this sample - `package.json` defines npm scripts and dependencies).
- **Bundler: esbuild** (required for this sample - `esbuild.config.mjs` and build scripts depend on it). Alternative bundlers like Rollup or webpack are acceptable for other projects if they bundle all external dependencies into `main.js`.
- Types: `obsidian` type definitions.

**Note**: This sample project has specific technical dependencies on npm and esbuild. If you're creating a plugin from scratch, you can choose different tools, but you'll need to replace the build configuration accordingly.

### Install

```bash
npm install
```

### Dev (watch)

```bash
npm run dev
```

### Production build

```bash
npm run build
```

## Linting

- ESLint is preconfigured with `eslint-plugin-obsidianmd` for Obsidian-specific rules.
- Run `npm run lint` to lint the project.
- Node imports are allowed only in test files; test registrations explicitly use `void` because Node's runner manages their completion.

## File & folder conventions

- **Organize code into multiple files**: Split functionality across separate modules rather than putting everything in `main.ts`.
- Source lives in `src/`. Keep `main.ts` small and focused on plugin lifecycle (loading, unloading, registering commands).
- **Example file structure**:
    ```
    src/
      main.ts           # Plugin entry point, lifecycle management
      settings.ts       # Settings interface and defaults
      commands/         # Command implementations
        command1.ts
        command2.ts
      ui/              # UI components, modals, views
        modal.ts
        view.ts
      utils/           # Utility functions, helpers
        helpers.ts
        constants.ts
      types.ts         # TypeScript interfaces and types
    ```
- Do not commit `node_modules/`, `tests-dist/`, or other temporary build files.
- Keep the plugin small. Avoid large dependencies. Prefer browser-compatible packages.
- Generated output should be placed at the plugin root or `dist/` depending on your build setup. Release artifacts must end up at the top level of the plugin folder in the vault (`main.js`, `manifest.json`, `styles.css`).

## Manifest rules (`manifest.json`)

- Must include (non-exhaustive):
    - `id` (plugin ID; for local dev it should match the folder name)
    - `name`
    - `version` (Semantic Versioning `x.y.z`)
    - `minAppVersion`
    - `description`
    - `isDesktopOnly` (boolean)
    - Optional: `author`, `authorUrl`, `fundingUrl` (string or map)
- Never change `id` after release. Treat it as stable API.
- Keep `minAppVersion` accurate when using newer APIs.
- Canonical requirements are coded here: https://github.com/obsidianmd/obsidian-releases/blob/master/.github/workflows/validate-plugin-entry.yml

## Testing

- Manual install for testing: copy `main.js`, `manifest.json`, `styles.css` (if any) to:
    ```
    <Vault>/.obsidian/plugins/<plugin-id>/
    ```
- Reload Obsidian and enable the plugin in **Settings → Community plugins**.

## Commands & settings

- Any user-facing commands should be added via `this.addCommand(...)`.
- If the plugin has configuration, provide a settings tab and sensible defaults.
- Persist settings using `this.loadData()` / `this.saveData()`.
- Use stable command IDs; avoid renaming once released.

## Versioning & releases

- **Every change to the plugin must bump the version**, because the release job publishes only a version that has no GitHub release yet; without a bump, BRAT never sees the change. Raise the last number each time (`0.1.4` → `0.1.5`), in the same PR as the change.
- Bump `version` in `manifest.json` (SemVer), `package.json` and `package-lock.json` (first two entries), and update `versions.json` to map plugin version → minimum app version.
- Never create a release or a tag by hand. GitHub Actions (`.github/workflows/obsidian-personal-tools.yml`) makes all of them: the tag is the `manifest.json` version, with no leading `v`, and the assets are `main.js`, `manifest.json` and `styles.css`.
- The user tests every change before the merge, from a pre-release of the PR:
    1. Open the PR from a branch of this repository (not a fork), with the version bump in it.
    2. Each push to the PR runs the checks, then publishes the GitHub pre-release `<version>-pr<PR number>.<run number>.<run attempt>` (for example `0.1.14-pr123.456.1`) and posts it to Telegram. The workflow writes this version into the `manifest.json` of the pre-release only; the files in Git keep `<version>`. It deletes the older pre-releases of the same PR. The last pre-release of a PR stays after the PR closes.
    3. No pre-release is made when a stable release of `<version>` already exists: the job logs a notice that the version needs a bump.
    4. When the job is done, give the user the pre-release tag (`gh release list --repo senaev/infra.senaev.com --limit 10`) and these steps: in the BRAT settings, edit **Senaev Personal Tools**, select the tag, and update. A device that tracks **Latest version** skips pre-releases, so it keeps the stable version. After the test, select **Latest version** again.
    5. After a new push, the old tag is deleted: give the user the new tag.
- Merge into infra main only with the user's approval, after the test. The merge publishes the stable `<version>` release, which is higher than its pre-releases, so a device on **Latest version** updates.

## Security, privacy, and compliance

Follow Obsidian's **Developer Policies** and **Plugin Guidelines**. In particular:

- Default to local/offline operation. Only make network requests when essential to the feature.
- No hidden telemetry. If you collect optional analytics or call third-party services, require explicit opt-in and document clearly in `README.md` and in settings.
- Never execute remote code, fetch and eval scripts, or auto-update plugin code outside of normal releases.
- Minimize scope: read/write only what's necessary inside the vault. Do not access files outside the vault.
- Clearly disclose any external services used, data sent, and risks.
- Respect user privacy. Do not collect vault contents, filenames, or personal information unless absolutely necessary and explicitly consented.
- Avoid deceptive patterns, ads, or spammy notifications.
- Register and clean up all DOM, app, and interval listeners using the provided `register*` helpers so the plugin unloads safely.

## UX & copy guidelines (for UI text, commands, settings)

- Prefer sentence case for headings, buttons, and titles.
- Use clear, action-oriented imperatives in step-by-step copy.
- Use **bold** to indicate literal UI labels. Prefer "select" for interactions.
- Use arrow notation for navigation: **Settings → Community plugins**.
- Keep in-app strings short, consistent, and free of jargon.

## Performance

- Keep startup light. Defer heavy work until needed.
- Avoid long-running tasks during `onload`; use lazy initialization.
- Batch disk access and avoid excessive vault scans.
- Debounce/throttle expensive operations in response to file system events.

## Coding conventions

- TypeScript with `"strict": true` preferred.
- **Keep `main.ts` minimal**: Focus only on plugin lifecycle (onload, onunload, addCommand calls). Delegate all feature logic to separate modules.
- **Split large files**: If any file exceeds ~200-300 lines, consider breaking it into smaller, focused modules.
- **Use clear module boundaries**: Each file should have a single, well-defined responsibility.
- Bundle everything into `main.js` (no unbundled runtime deps).
- Avoid Node/Electron APIs if you want mobile compatibility; set `isDesktopOnly` accordingly.
- Prefer `async/await` over promise chains; handle errors gracefully.

## Mobile

- Where feasible, test on iOS and Android.
- Don't assume desktop-only behavior unless `isDesktopOnly` is `true`.
- Avoid large in-memory structures; be mindful of memory and storage constraints.

## Agent do/don't

**Do**

- Add commands with stable IDs (don't rename once released).
- Provide defaults and validation in settings.
- Write idempotent code paths so reload/unload doesn't leak listeners or intervals.
- Use `this.register*` helpers for everything that needs cleanup.

**Don't**

- Introduce network calls without an obvious user-facing reason and documentation.
- Ship features that require cloud services without clear disclosure and explicit opt-in.
- Store or transmit vault contents unless essential and consented.

## Common tasks

### Organize code across multiple files

**main.ts** (minimal, lifecycle only):

```ts
import { Plugin } from 'obsidian';
import { MySettings, DEFAULT_SETTINGS } from './settings';
import { registerCommands } from './commands';

export default class MyPlugin extends Plugin {
	settings!: MySettings;

	async onload() {
		this.settings = Object.assign(
			{},
			DEFAULT_SETTINGS,
			(await this.loadData()) as Partial<MySettings>,
		);
		registerCommands(this);
	}
}
```

**settings.ts**:

```ts
export interface MySettings {
	enabled: boolean;
	apiKey: string;
}

export const DEFAULT_SETTINGS: MySettings = {
	enabled: true,
	apiKey: '',
};
```

**commands/index.ts**:

```ts
import { Plugin } from 'obsidian';
import { doSomething } from './my-command';

export function registerCommands(plugin: Plugin) {
	plugin.addCommand({
		id: 'do-something',
		name: 'Do something',
		callback: () => doSomething(plugin),
	});
}
```

### Add a command

```ts
this.addCommand({
	id: 'your-command-id',
	name: 'Do the thing',
	callback: () => this.doTheThing(),
});
```

### Persist settings

```ts
interface MySettings { enabled: boolean }
const DEFAULT_SETTINGS: MySettings = { enabled: true };

async onload() {
  this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData() as Partial<MySettings>);
  await this.saveData(this.settings);
}
```

### Register listeners safely

```ts
this.registerEvent(
	this.app.workspace.on('file-open', (f) => {
		/* ... */
	}),
);
this.registerDomEvent(activeWindow, 'resize', () => {
	/* ... */
});
this.registerInterval(
	window.setInterval(() => {
		/* ... */
	}, 1000),
);
```

## Troubleshooting

- Plugin doesn't load after build: ensure `main.js` and `manifest.json` are at the top level of the plugin folder under `<Vault>/.obsidian/plugins/<plugin-id>/`.
- Build issues: if `main.js` is missing, run `npm run build` or `npm run dev` to compile your TypeScript source code.
- Commands not appearing: verify `addCommand` runs after `onload` and IDs are unique.
- Settings not persisting: ensure `loadData`/`saveData` are awaited and you re-render the UI after changes.
- Mobile-only issues: confirm you're not using desktop-only APIs; check `isDesktopOnly` and adjust.

## References

- Obsidian sample plugin: https://github.com/obsidianmd/obsidian-sample-plugin
- API documentation: https://docs.obsidian.md
- Developer policies: https://docs.obsidian.md/Developer+policies
- Plugin guidelines: https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines
- Style guide: https://help.obsidian.md/style-guide

## H1 filename sync

`src/headingSync/` replaces Filename Heading Sync 1.11.0, reviewed against upstream
1.12.0 (https://github.com/dvcrn/obsidian-filename-heading-sync/tree/1.12.0).
Heading → filename synchronization is retained. After layout readiness, parsed metadata
changes for the active Markdown note schedule a per-file 1000 ms debounce and serialized sync.
The first parsed H1 (ATX or Setext) supplies the basename. Obsidian parsing excludes code and
frontmatter. No startup scan, commands, or settings.

A note without an H1 gets `# <basename>` after its frontmatter (`headingInsertion.ts`), with
the same exclusions as renaming. Notes with an empty body and `Untitled`/`Untitled N` notes are
skipped: a new note is named after its first edit, and an `Untitled` H1 would rename it back.
The frontmatter split is `stripFrontmatter` from senaev-utils, shared with obsidian-sync. It
accepts only `\n` line endings, so a note that starts with `---` but has no block that it can
split (unterminated, CRLF) is skipped too.
`Vault.process` writes only if the content is unchanged since the read. An existing H1 is never
changed to match a renamed file.
Ignored folders, exact filenames and filename substrings are string lists in
`headingSyncPolicy.ts`. Folder matching respects path segment boundaries at any depth; stream
and short-link substring rules apply only to filenames. Excalidraw, Kanban and
files outside the vault are excluded too. Stock upstream filename
sanitization removes `\\/:|#^[]`, leaving the source H1 untouched. Optional length truncation
is omitted, matching the existing configuration. Conflicts never overwrite; failures show a notice.
Renaming uses FileManager to update links according to Obsidian preferences. The separate
Filename Heading Sync plugin is disabled to prevent reverse-sync races.

Manual QA: edit an H1 containing hashes; confirm only the filename loses hashes; test a
duplicate target, excluded periodic/template/stream files, two rapidly edited notes, Setext
H1, H1 examples inside fences, links to the renamed note, and unload during debounce.
Edit a note without an H1, with and without frontmatter, and a new `Untitled` note.
