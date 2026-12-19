# Senaev Personal Tools

## Daily-note creation

The daily-note template lives in the `senaev-utils` npm package
(`src/obsidianDailyNotes/dailyNoteTemplate.ts` in infra.senaev.com), shared with obsidian-sync,
which creates a missing daily note the same way before it writes a diary record into it. It
renders reminders from vault note properties and the
`⬆️ Daily Note ⬆️` line, above which diary records are inserted; the plugin draws the reminder
list above the first `---` (see `src/reminders/`). Use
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
Only direct `periodic/day/YYYY-MM-DD.md` files with real calendar dates qualify. A date-named
note created elsewhere must first be moved into this folder. No whole-vault startup scan occurs.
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


## Install with BRAT

Install and enable BRAT in Obsidian. Under **Settings → BRAT → Add Plugin**, enter
`senaev/infra.senaev.com` and select **Latest version**. Enable **Senaev Personal Tools**
under **Community plugins**. Use BRAT’s update command or enable automatic updates.

## Build and release

From `obsidian-personal-tools/`, run `npm ci`, `npm run lint`, `npm run typecheck`,
`npm test`, and `npm run build`. The build stages `main.js`, `manifest.json`, and
`styles.css` in `dist/`. For local testing, copy those files into
`<vault>/.obsidian/plugins/senaev-personal-tools/`.

Run `npm version patch --no-git-tag-version` or choose the appropriate version bump.
When the version lands on infra main, GitHub Actions checks the plugin, publishes the
release assets under the manifest version, and sends a Telegram notification. The
repository’s release list is also the BRAT feed, so publish unrelated releases elsewhere.

To test a PR before the merge, each push to a PR from a branch of this repository that bumps
the version publishes a GitHub pre-release, for example `0.0.0-pr123.456.1`, and posts its tag
to Telegram. In the BRAT settings, edit **Senaev Personal Tools** and select that tag. **Latest
version** installs the highest semver release, pre-releases included; the `0.0.0` keeps PR builds
below every stable release, so other devices keep the stable version. Select
**Latest version** again after the test. A new push replaces the pre-release of the PR. The last
pre-release stays after the PR closes; delete old ones by hand.
