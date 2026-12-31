# Senaev Personal Tools

## Daily-note creation

The daily-note template lives in the `senaev-utils` npm package
(`src/obsidianDailyNotes/dailyNoteTemplate.ts` in infra.senaev.com), shared with obsidian-sync,
which creates a missing daily note the same way before it writes a diary record into it. A new
daily note has only frontmatter: an empty property for each diary check that its schedule expects
that day and for each diary score. The daily note filename supplies the calendar date. The text
below the properties is the diary; obsidian-sync adds diary records at its end.
Header/footer widgets remain separate. To change the
template, change senaev-utils, wait for the `ci` release, and update the exact version in
`package.json`, as for the reminder rules below.

There is no template file: `_templates/Daily note template.md` was deleted.
`registerDailyNoteCreation.ts` handles vault create/rename and workspace file-open events after
layout readiness, so direct file creation, calendar/Periodic Notes actions, full-path links,
untitled-note renaming and opening notes synced from another device all work.
Only direct `periodic/day/YYYY-MM-DD.md` files with real calendar dates qualify. A date-named
note created elsewhere must first be moved into this folder. No whole-vault startup scan occurs.
The active note is checked once at layout readiness.

Initialization fills only whitespace-only files. Any other content, also only frontmatter, is left
unchanged, so a property that you remove does not come back. Opening a blank note fills it only for
today and later days: a past note without text stays as it is.
`Vault.process` atomically rechecks content before writing; a preliminary read avoids no-op
writes. Per-file jobs serialize overlapping events and recheck changes received during a write.
Unload cancels pending work; failed work can be retried by reopening the note.

The command **Senaev Personal Tools: Open or create today’s daily note** works without Periodic
Notes and creates missing folders. Existing Periodic Notes commands and shortcuts keep working.
The old Templater daily folder rule and `dailyBody.js` are removed. Templater stays enabled for
manual insertion of the three static interview templates; their migration is a separate change.
The manifest requires Obsidian 1.11.4 for the APIs of the sync (`src/sync/`).

Validation: run lint, typecheck, tests and build. The template itself is tested in senaev-utils. For manual desktop
and mobile QA, create a daily note via Periodic Notes/calendar, a full-path link, file explorer,
rename/move, and the personal command; reopen it and check that a diary check persists.
Also open a synced note with diary content and verify that it is untouched.


## Sync

Our own sync of the vault with `api.senaev.com`, off by default. To turn it on, open **Settings → Keychain** in Obsidian
and add a secret with the ID `senaev-sync-token` and the token from Vault. Remove the secret to turn the sync off.

The token stays on the device and only in this vault, so each device needs it once. The plugin settings show the status.
The command **Open sync log** shows live what the sync does. Never use it together with Obsidian Sync.

The settings in `.obsidian/` sync too: hotkeys, plugins with their settings, themes and so on. When they come from
another device, a message asks to restart Obsidian. Restart before you change any setting: otherwise Obsidian can save
its old settings again, and they go to all devices.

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
