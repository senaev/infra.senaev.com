# Worklog

## 2027-01-02 11:34 — Prepare the property cutover before the evening reminder

The owner asked to advance the property rename and remove the previous startup migration before
the evening reminder wherever possible. The item definitions include 15 checks that still rely on
the default person. Write their assignments explicitly as part of the one-off rename. Test the
updated Obsidian plugin against migrated notes before releasing it.

## 2027-01-02 11:25 — Prepare the live test and preview the property rename

The reminder cutover merged in [#861](https://github.com/senaev/infra.senaev.com/pull/861/changes).
Both private person bindings and the new bot's membership of both groups were verified.
The live test at 20:00 Europe/Madrid on 2027-01-03 still needs to confirm both reminder
deliveries, button writes, and the message refresh from the vault watcher.

A read-only preview found 18 unique IDs across 3 score definitions and 15 check definitions.
It found 425 value keys and 14 message-ID keys across 32 daily notes dated 2026-12-01 through
2027-01-02, with zero proposed key collisions in that window. Run the full-vault preview
before applying the rename.

## 2027-01-02 10:34 — Use the item ID in daily value keys

The owner clarified in chat that check and score definitions use distinct item IDs.
The eventual daily value key is `diary_tracking-<person>-<id>`, for example
`diary_tracking-senaev-mood`. The item note defines the type and lists its people
separately. Verify the shared ID namespace before migrating the vault.

## 2027-01-02 10:02 — Make the diary-tracking property names consistent

The owner asked to make the `diary_tracking-` prefix consistent across the project's
frontmatter properties. This is the final project task, after the new Telegram
reminder has been tested. It covers check and score definitions and daily values,
along with the rest of the diary-tracking properties.

## 2027-01-02 09:43 — One cutover for the new diary bot

The owner agreed in chat to have one n8n workflow call obsidian-sync directly at
20:00 Europe/Madrid. The endpoint initializes the shared daily note once and uses
the same logic to send the two messages. Each private person note holds the group
chat ID and the Telegram user ID. A button can set a value only when both IDs
match. The owner asked to replace the old path in one release before the next
evening's test. The new bot sends fresh messages and leaves the old messages alone.

## 2026-12-25 12:58 — Format of check notes decided

The owner asked to start the first step now (chat, 2026-12-25), and chose, from two options each:

- "Own habit note": each check gets its own note like the scores, instead of a `## Diary check` section in
  any note. 7 of the 15 checks are defined in other notes: people, wiki and topic notes.
- "Minimal": `# <title>`, `## Key question`, `## Criteria`; not the full score format with Description
  and Guidance.

Survey of the check notes (2026-12-25, obsidian-search `diary_check: `): 15 checks, none with a fixed
body. "Cold shower" has `## Criteria` and `## Reason`, "Full-body exercises" a line "Criteria: …",
"Plan the next day" only dated logs.

## 2026-12-25 12:14 — Project created with the next steps

The owner asked to document this work and add the next tasks (chat, 2026-12-25):

- After the own Obsidian sync project: standardize check notes like score notes, so that the
  description of a check is easy to read.
- Then add the checks to the Telegram message; they work just like the score buttons.
- Then scores for the owner's wife: separate frontmatter properties in the owner's daily notes, not
  shown in the owner's Obsidian or Telegram, delivered to a separate chat. Details to decide later.

## 2026-12-23 22:39 — Agents ask with interactive inputs

PR #612, merged and deployed. Step 5 of `DIARY_TRACKING_WORKFLOW`: when the client can show interactive
inputs (checkboxes, choice buttons, forms), the agent uses them, Yes / No for a check and the values for
a score; any item can stay unanswered; otherwise the text list. The owner asked for it after seeing
ChatGPT's tracking widget, then asked to relax the first wording ("one form", "one button").

## 2026-12-19 — Telegram title without ❓; slow buttons out of scope

PR #516, merged and deployed: the message title is `Diary tracking, <date>:`; the owner chose to keep
the title and remove only the emoji. A score button press takes about 7.5 s (POST
`/diary-tracking-items/value` about 4.2 s, GET about 2.1 s, each walking the whole vault); the owner
left it out of scope.
