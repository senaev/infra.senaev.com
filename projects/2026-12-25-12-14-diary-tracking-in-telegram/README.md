# Diary tracking in Telegram

- [ ] All diary tracking items, checks and scores, are filled from Telegram, and a second person has her own scores in her own chat

## Goal

Today the Telegram message of diary tracking has only the diary scores. The owner wants:

1. The diary checks in the same Telegram message, with buttons that work just like the score buttons.
2. Diary scores for the owner's wife: kept in the owner's daily notes, sent to a separate Telegram chat
   where she answers with buttons, and left out of the owner's Telegram message.

## Context

| Part | Where |
|---|---|
| Score definition (frontmatter of a score note) | `senaev-utils/src/obsidianDailyNotes/diaryScores.ts` |
| Score note body: a title, a `Description` section and a table of what each value means | `senaev-utils/src/obsidianDailyNotes/diaryScoreNote.ts` (`parseDiaryScoreExplanation`) |
| Check definition (frontmatter of a check note) | `senaev-utils/src/obsidianDailyNotes/diaryChecks.ts` |
| Check note body: a title, a `Key question` and `Criteria` | `senaev-utils/src/obsidianDailyNotes/diaryCheckNote.ts` (`parseDiaryCheckExplanation`) |
| Telegram message, buttons, and note-change watcher | `obsidian-sync/src/diary-tracking-items/` |
| Items read from the vault for the message | `obsidian-sync/src/diary-tracking-items/` |
| Agent workflow for tracking after a diary record | `senaev-utils/src/obsidianVaultTools/vaultToolDefinitions.ts` (`DIARY_TRACKING_WORKFLOW`) |

Done earlier in this work:

- The Telegram message title is `Diary tracking, <date>:`, without the ❓ emoji
  ([#516](https://github.com/senaev/infra.senaev.com/pull/516/changes)).
- Agents ask about the empty items with checkboxes and choice buttons when their client can show them,
  and with a text list otherwise ([#612](https://github.com/senaev/infra.senaev.com/pull/612/changes)).
- A tap on a check or a score in a daily note no longer makes the note flicker or scroll to the cursor
  ([#670](https://github.com/senaev/infra.senaev.com/pull/670/changes)).
- Checks are listed by section (morning, day, evening), then by their order
  ([#679](https://github.com/senaev/infra.senaev.com/pull/679/changes)).

A score button press takes about 7.5 s: each obsidian-sync call walks the whole vault
(`obsidian-sync/src/vault-tools/diaryTracking/dailyContentSource.ts`). The owner left it out of scope
(2026-12-19); the [own Obsidian sync](../2026-12-23-12-29-own-obsidian-sync/README.md) project may make it fast.

## Plan

The owner started the first step on 2026-12-25, before the own Obsidian sync project is finished. The
details of each step are decided when it starts.

- [x] **Standard check notes.** Give check notes a fixed body, like score notes, so that the code reads
  the description of a check (what counts as done) from its note. The owner's decisions (2026-12-25):
  - The body is minimal: `# <title>`, `## Key question` (one yes or no question) and `## Criteria`
    (what counts as done, when skipping is fine). Other sections, such as dated logs, may follow.
  - On 2026-12-29 the owner changed the first decision: a check defined in a person, wiki or topic note
    stays there, and that note gets the two sections, instead of a new note in `@senaev/habits/`.
  - [x] Parser in senaev-utils: `diaryCheckNote.ts`, sharing the note reader with score notes (`diaryTrackingNote.ts`)
    ([#635](https://github.com/senaev/infra.senaev.com/pull/635/changes))
  - [x] Migrate the 15 check notes; the owner reviewed the text before it was written (2026-12-29)
- [x] **Checks in Telegram.** Add the empty checks to the diary tracking message, with buttons that work
  the same way as the score buttons: set a value, change it, clear it. Checks reuse the score code
  through a table of item kinds, in three stacked pull requests, deployed on 2026-12-30:
  - [x] Items and button data name their kind ([#718](https://github.com/senaev/infra.senaev.com/pull/718/changes))
  - [x] Yes and No buttons and the key question and criteria of a check
    ([#719](https://github.com/senaev/infra.senaev.com/pull/719/changes))
  - [x] obsidian-sync returns the checks and sets them
    ([#720](https://github.com/senaev/infra.senaev.com/pull/720/changes))
- [ ] **Scores for a second person.** Scores of the owner's wife in the owner's daily notes, each person
  with a Telegram chat of their own. The owner's decisions (2027-01-01):
  - People are named like their notes in the vault: the owner is `senaev`, the wife is `<wife>` here
    (her name stays out of this public repository).
  - The property of a value names the person between the kind and the item:
    `diary_score-<wife>-how_i_feel: 7`, `diary_check-senaev-wake_up_consistently: true`. The message id
    too: `telegram_diary_tracking_items_message-senaev`. Every existing daily note is migrated to these
    names, with no support of the old ones left.
  - The settings in the note of an item are shared by checks and scores: `diary_tracking-section`
    (required for both; the scores of today get `evening`), `diary_tracking-order`,
    `diary_tracking-people: [senaev, <wife>]`, `diary_tracking-schedule`, `diary_tracking-label` and
    `diary_tracking-heading`. Only `diary_score-higher_is_better` keeps its kind. A setting has two parts
    and a value three, so they cannot be confused. At first only the names are shared: schedules, labels
    and headings of scores come to Telegram later, when the owner wants them.
  - An item without `diary_tracking-people` belongs to `senaev` for now. Within this project every item
    note gets the property, and then the default is removed.
  - The values of both people are in the same daily note, so the Properties view of Obsidian shows them
    all; the Telegram message of a person shows only their items.
  - The design lets a person have checks too; for now the wife gets only scores.
  - Each person has a group with the bot. The group selects the person and the sender must match
    the Telegram user ID in that person's note.

  Steps:
  - [x] Chat id of the group of `senaev` ([#849](https://github.com/senaev/infra.senaev.com/pull/849/changes))
  - [x] Shared `diary_tracking-*` settings, and the migration of the item notes
    ([#851](https://github.com/senaev/infra.senaev.com/pull/851/changes))
  - [x] Chat id of the group of the wife ([#852](https://github.com/senaev/infra.senaev.com/pull/852/changes))
  - [x] The person in the value and message properties, and the migration of the daily notes, together with
    every reader: obsidian-sync, cluster-helper, the Obsidian plugin and the MCP tools (the vault has no
    queries of them). obsidian-sync renames the old properties of the daily notes at each start
    (`migrateDiaryTrackingProperties.ts`) ([#853](https://github.com/senaev/infra.senaev.com/pull/853/changes))
  - [ ] Remove the startup migration as part of the final property cutover below
  - [x] The reminder of `senaev` moves to its group. The message of the day of the move stays in the direct
    chat and its buttons stop working; the next day's message is in the group
    ([#856](https://github.com/senaev/infra.senaev.com/pull/856/changes))
  - [x] The original group flow accepted presses from any member ([#857](https://github.com/senaev/infra.senaev.com/pull/857/changes)). The dedicated bot checks the user and group.
  - [ ] The chat of the wife and her reminder with her scores, sent at the same time as the reminder of
    `senaev` (20:00 Europe/Madrid, the owner's decision of 2027-01-01):
    - [x] `diary_tracking-people`: a note defines an item for each of its people, and a new daily note
      gets a value of each. The message of `senaev` and the Obsidian plugin show only the items of
      `senaev` ([#858](https://github.com/senaev/infra.senaev.com/pull/858/changes))
    - [x] obsidian-sync and the reminder take the person: their items and their message id
      ([#859](https://github.com/senaev/infra.senaev.com/pull/859/changes))
    - [x] `<wife>` added to the three score notes: `diary_tracking-people: [senaev, <wife>]` in
      `@senaev/habits/🌿 How I feel.md`, `🔋 Energy level.md` and `🧠 Psychological stress.md`, with the
      owner's consent (2027-01-02). New daily notes have `diary_score-<wife>-*`; nothing asks for them yet
    - [x] Dedicated bot, n8n workflow, and both private person bindings
      ([#861](https://github.com/senaev/infra.senaev.com/pull/861/changes))
    - [ ] Verify both reminders and their buttons at the [live test](#verification)
  - [ ] Every item note lists its people, and the default person is removed
- [ ] **Use the `diary_tracking-` prefix for every diary-tracking frontmatter property.** Prepare
  the code, pre-release, and vault diff before the evening reminder. Apply the vault rename with
  the release so the Obsidian plugin and obsidian-sync read the same schema.
  - Item notes declare their ID and type with `diary_tracking-score: mood` or
    `diary_tracking-check: shower`. They list the applicable people in `diary_tracking-people`.
  - Daily notes use `diary_tracking-<person>-<id>` for either kind, such as
    `diary_tracking-senaev-mood: 7`. Readers get the type from the item's definition.
    Before migrating, verify that IDs are unique across score and check definitions.
  - The score direction becomes `diary_tracking-higher_is_better`. The bot stores its message ID
    under `diary_tracking-telegram-message_id-<person>`, with an extra segment to keep these keys
    distinct from daily value keys. The vault, templates, plugin, MCP tools, and reminder switch
    together. Check that the values, person assignments, and message IDs survive the rename.
  - A read-only vault search found 18 distinct definition IDs and 9,489 value keys and 14 message-ID
    keys across 970 daily notes, with zero proposed key collisions. Fifteen definition notes need an
    explicit owner assignment. Recheck the vault immediately before applying the one-off rename and
    show the resulting diff in chat.

## Reminder in obsidian-sync

One n8n workflow calls `POST /diary-tracking-items/send` on obsidian-sync directly
at 20:00 Europe/Madrid. The obsidian-sync NetworkPolicy allows traffic from the
n8n pod on the mTLS port, and the route accepts the n8n client certificate. The
request supplies the diary date. The handler initializes the shared daily note
once when needed, then uses the same logic to send the two reminders. Sends and
button actions for a given date share a queue so they write the same note in order.

Each person's private `_people/@<person>.md` holds two numeric properties.

| Property | Meaning |
|---|---|
| `diary_tracking-telegram_chat_id` | Telegram group for this person's reminder |
| `diary_tracking-telegram_user_id` | Telegram user who can press buttons in that group |

Both private person bindings were verified before deployment. For the second
person, the new bot's group administrator lookup identified the group creator.
The bot checks the configured group, user, and its own saved message ID for every
button press.

Deploy the workflow, network and service changes together. The new bot sends
fresh messages using `telegram_diary_tracking_items_message-<person>` in the daily
note. Remove the old workflow routing, webhook handling and interservice reminder
routes in the same cutover. The older Telegram messages stay as they are.

The new bot token is provisioned as `TG_TOKEN_DIARY_TRACKING_BOT`. The bot's
membership of both groups was verified before deployment.

A value button saves the day's tracking value and acknowledges the press. The
vault change watcher refreshes reminders for any changed daily note with saved
message IDs. At startup it also checks today and yesterday. Explanation buttons
edit the message directly because they don't write to the daily note.

## Verification

The live test is scheduled for 2027-01-03 at 20:00 Europe/Madrid.

- [ ] Confirm the scheduled n8n run calls obsidian-sync and `Diary tracking reminder done` logs
  two `sent` results for the test date.
  Verify that one daily note holds both message IDs and each group receives one message from the new bot.
- [ ] Check that each message shows the empty items assigned to its recipient. The owner sees checks
  and scores. The second recipient sees her scores.
- [ ] Have each recipient press a value button. Confirm that the shared daily note records the value
  under the correct person's key and the watcher refreshes the same message in that person's group.
- [ ] Change a tracking value in Obsidian and confirm the same message reflects it. If both recipients
  already have access to a group, confirm that a press by the other recipient leaves the note intact.

A check note with a missing or broken section fails validation with its line. Every existing check note passes.
