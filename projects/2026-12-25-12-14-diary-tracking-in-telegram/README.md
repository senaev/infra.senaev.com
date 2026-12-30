# Diary tracking in Telegram

- [ ] All diary tracking items, checks and scores, are filled from Telegram, and a second person has her own scores in her own chat

## Goal

Today the Telegram message of diary tracking has only the diary scores. The owner wants:

1. The diary checks in the same Telegram message, with buttons that work just like the score buttons.
2. Diary scores for the owner's wife: kept in the owner's daily notes, sent to a separate Telegram chat
   where she answers with buttons, and hidden from the owner's Obsidian and Telegram.

## Context

| Part | Where |
|---|---|
| Score definition (frontmatter of a score note) | `senaev-utils/src/obsidianDailyNotes/diaryScores.ts` |
| Score note body: a title, a `Description` section and a table of what each value means | `senaev-utils/src/obsidianDailyNotes/diaryScoreNote.ts` (`parseDiaryScoreExplanation`) |
| Check definition (frontmatter only; the body has no fixed format) | `senaev-utils/src/obsidianDailyNotes/diaryChecks.ts` |
| Telegram message and buttons | `cluster-helper/src/diaryTrackingItems/` |
| Items read from the vault for the message | `obsidian-sync/src/diary-tracking-items/` |
| Agent workflow for tracking after a diary record | `senaev-utils/src/obsidianVaultTools/vaultToolDefinitions.ts` (`DIARY_TRACKING_WORKFLOW`) |

Done earlier in this work:

- The Telegram message title is `Diary tracking, <date>:`, without the ❓ emoji
  ([#516](https://github.com/senaev/infra.senaev.com/pull/516/changes)).
- Agents ask about the empty items with checkboxes and choice buttons when their client can show them,
  and with a text list otherwise ([#612](https://github.com/senaev/infra.senaev.com/pull/612/changes)).

A score button press takes about 7.5 s: each obsidian-sync call walks the whole vault
(`obsidian-sync/src/vault-tools/diaryTracking/dailyContentSource.ts`). The owner left it out of scope
(2026-12-19); the [own Obsidian sync](../2026-12-23-12-29-own-obsidian-sync/README.md) project may make it fast.

## Plan

The owner started the first step on 2026-12-25, before the own Obsidian sync project is finished. The
details of each step are decided when it starts.

- [ ] **Standard check notes.** Give check notes a fixed body, like score notes, so that the code reads
  the description of a check (what counts as done) from its note. The owner's decisions (2026-12-25):
  - Each check has its own note, like a score. A check now defined in a person, wiki or topic note
    (7 of the 15) moves to a new note in `@senaev/habits/` that links to it.
  - The body is minimal: `# <title>`, `## Key question` (one yes or no question) and `## Criteria`
    (what counts as done, when skipping is fine). Other sections, such as dated logs, may follow.
  - [ ] Parser in senaev-utils: `diaryCheckNote.ts`, sharing the note reader with score notes (`diaryTrackingNote.ts`)
  - [ ] Migrate the 15 check notes; the owner reviews the text before it is written
- [ ] **Checks in Telegram.** Add the empty checks to the diary tracking message, with buttons that work
  the same way as the score buttons: set a value, change it, clear it.
- [ ] **Scores for a second person.** Scores of the owner's wife in the owner's daily notes, as their own
  frontmatter properties. To decide: how they are defined and named, how Obsidian and the owner's Telegram
  message leave them out, and how her chat is configured.

## Verification

- A check note with a missing or broken section fails validation with its line; every existing check note passes.
- The Telegram message lists the empty checks and scores of the day; a button press sets the value in the
  daily note, and the message shows the new state.
- The wife's scores appear only in her chat; her button presses set her properties in the daily note; the
  owner's Obsidian and Telegram message do not show them.
