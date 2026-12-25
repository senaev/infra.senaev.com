# Worklog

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
