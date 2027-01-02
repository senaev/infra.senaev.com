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
| Telegram message and buttons (moving to obsidian-sync, see [Reminder in obsidian-sync](#reminder-in-obsidian-sync)) | `cluster-helper/src/diaryTrackingItems/` |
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
  - Each person has a group with the bot, and only that person is in it, so any press in it counts; the
    chat gives the person, so the button data does not change.

  Steps:
  - [x] Chat id of the group of `senaev` ([#849](https://github.com/senaev/infra.senaev.com/pull/849/changes))
  - [x] Shared `diary_tracking-*` settings, and the migration of the item notes
    ([#851](https://github.com/senaev/infra.senaev.com/pull/851/changes))
  - [x] Chat id of the group of the wife ([#852](https://github.com/senaev/infra.senaev.com/pull/852/changes))
  - [x] The person in the value and message properties, and the migration of the daily notes, together with
    every reader: obsidian-sync, cluster-helper, the Obsidian plugin and the MCP tools (the vault has no
    queries of them). obsidian-sync renames the old properties of the daily notes at each start
    (`migrateDiaryTrackingProperties.ts`) ([#853](https://github.com/senaev/infra.senaev.com/pull/853/changes))
  - [ ] The migration is removed once every device has the new plugin and no daily note has an old name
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
    - [ ] Her reminder in her group: see [Reminder in obsidian-sync](#reminder-in-obsidian-sync) below
  - [ ] Every item note lists its people, and the default person is removed
- [ ] **Use the `diary_tracking-` prefix for every diary-tracking frontmatter property.** Do this
  after the Telegram cutover and its live test.
  - Item notes declare their ID and type with `diary_tracking-score: mood` or
    `diary_tracking-check: shower`. They list the applicable people in `diary_tracking-people`.
  - Daily notes use `diary_tracking-<person>-<id>` for either kind, such as
    `diary_tracking-senaev-mood: 7`. Readers get the type from the item's definition.
    Before migrating, verify that IDs are unique across score and check definitions.
  - Bring remaining tracking properties under the same prefix, including score settings and
    the active bot's message IDs. Update the vault notes, templates, Obsidian plugin, MCP tools,
    and reminder together. Verify that scores, checks, person assignments, and active bot
    message IDs survive the rename.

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

The owner ID is already recorded in infrastructure. For the other person, have
her send a command addressed to the new bot in her group. A setup operator reads
the command's sender and chat IDs from the new bot's `getUpdates` response and
records the verified values in the private note. The addressed command is visible
to the bot with privacy mode on. The bot checks the configured group, user, and
its own saved message ID for every button press.

Deploy the workflow, network and service changes together. The new bot sends
fresh messages using `telegram_diary_tracking_bot_message-<person>` in the daily
note. Remove the old workflow routing, webhook handling and interservice reminder
routes in the same cutover. The older Telegram messages stay as they are.

Before the cutover, provision the new bot token as `TG_TOKEN_DIARY_TRACKING_BOT`
and verify both person notes and the new bot's membership of both groups. The
first live test is 2027-01-03 at 20:00 Europe/Madrid.

## Verification

- A check note with a missing or broken section fails validation with its line; every existing check note passes.
- The Telegram message lists the empty checks and scores of the day; a button press sets the value in the
  daily note, and the message shows the new state.
- The wife's scores appear only in her chat; her button presses set her properties in the daily note; the
  owner's Telegram message does not show them.
