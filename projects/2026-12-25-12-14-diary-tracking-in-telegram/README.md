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
  - [x] Any press in the group counts, not only the presses of its person
    ([#857](https://github.com/senaev/infra.senaev.com/pull/857/changes))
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

## Reminder in obsidian-sync

The owner's decision of 2027-01-02: the diary tracking reminder moves from cluster-helper into
obsidian-sync, with its own Telegram bot. This replaces the earlier plan to read the person of a chat
in cluster-helper (a Vault key with the wife's name, or an obsidian-sync route that lists the people).

### Why

- The wife's person name must stay out of this public repository, so the binding "chat → person"
  cannot be in `global-values.yaml`. It goes into the vault, the person note of each person.
- Today every press and every change of a daily note crosses two services: cluster-helper asks
  obsidian-sync for the items, the explanation, sets a value, keeps the message id, creates the daily
  note, and obsidian-sync reports each changed note back to cluster-helper. In obsidian-sync all of it is
  a local call on the vault, and the HTTP routes and clients go away. A press may also get faster than
  the 7.5 s of today (see [Context](#context)); measure it, do not promise it.
- obsidian-sync runs as one replica with the `Recreate` strategy
  (`provisioning/helm/senaev-com/templates/obsidian-sync.yaml`), so only one process ever polls the bot:
  Telegram allows one `getUpdates` reader per bot.

### The owner's decisions (2027-01-02)

- A new Telegram bot, used only by obsidian-sync. Its token is in Vault `senaev-com-kv`, key
  `TG_TOKEN_DIARY_TRACKING_BOT` (the owner created it on 2027-01-02). The owner adds the bot to both
  groups (the group of `senaev` and the group of the wife); it needs no admin rights: presses on its own
  buttons reach it. Before the reminder step, ask the owner whether the bot is in both groups.
- obsidian-sync gets the updates by long polling, not by a webhook.
- A person is a note named `@<person>.md` with the property `diary_tracking-telegram_chat_id` (the
  owner confirmed the name and the property on 2027-01-02), the id
  of the person's group. The name without `@` is the person of the value properties
  (`diary_score-<person>-<name>`), so it must pass `isDiaryName`
  (`senaev-utils/src/obsidianDailyNotes/diaryScores.ts`). The notes are `_people/@senaev.md` and
  `_people/@<wife>.md`. A note like `@<first>-<last>.md` cannot be a person (`-` separates the parts of a
  property), but only notes with the chat property are read, so this does not matter. A note with the
  property and an invalid name is reported like an invalid item note (`onInvalid`, a warning log).
- The chat ids leave the Helm chart and the repository (confirmed by the owner on 2027-01-02): `diaryTrackingSenaevChatId` and `diaryTrackingWifeChatId` in
  `provisioning/helm/global-values.yaml`, `DIARY_TRACKING_SENAEV_CHAT_ID` and
  `DIARY_TRACKING_WIFE_CHAT_ID` in `provisioning/helm/senaev-com/templates/cluster-helper.yaml` and
  `cluster-helper/src/env.ts`, and their entries in `cluster-helper/src/ignoredChatsWhitelist.ts`.
  Their values go into the two person notes (copy them from `global-values.yaml` before removing them).
  The old bot (`TG_TOKEN_SENAEV_COM_BOT`) can stay in the groups or be removed by the owner.
- Any press in a person's group counts: only that person and the bots are in it.

### What exists today (2027-01-02)

- cluster-helper (`cluster-helper/src/diaryTrackingItems/`):
  - `diaryTrackingItemsMessage.ts`: the text and the keyboard, the button data
    (`diary-tracking-item:<date>:<c|s>:<name>[:value]`, at most 64 bytes), `parseDiaryTrackingItemButton`
    (data, person), `isDiaryTrackingItemButton`, `diaryTrackingItemButtonDate`, `formatDiaryTrackingValue`.
    Pure code, with tests.
  - `diaryTrackingItemsReminder.ts`: `createDiaryTrackingItemsReminder({ person, vault, chat })` with
    `send(date)`, `pressButton({ id, data })`, `noteChanged(date)` and `person`. It runs the work of a day in
    order (`runInOrder`), keeps a message whose id is in the note for good, deletes a just-sent message only
    when the note surely does not keep its id, and shows the explanation of an item on a press of its name.
    `vault` is the `DiaryTrackingItemsVault` interface (calls of obsidian-sync), `chat` is
    `DiaryTrackingItemsChat` (`send`, `edit`, `delete`, `answerButton`).
  - `diaryTrackingItemsChat.ts`: `DiaryTrackingItemsChat` over the Bot API for one chat and token.
  - `registerDiaryTrackingItemsRoutes.ts`: `POST /diary-tracking-items/send` (n8n; sends the reminder of
    every person, 502 when any failed) and `POST /diary-tracking-items/changed` (obsidian-sync;
    `{ date, person }`).
  - `run.ts` creates the one reminder of `senaev` in `DIARY_TRACKING_SENAEV_CHAT_ID` with
    `TG_TOKEN_SENAEV_COM_BOT`; `processTelegramWebhookData.ts` routes callback queries from that chat to
    `pressButton`; `obsidianSyncApi.ts` has `getDiaryTrackingItems`, `getDiaryTrackingItemExplanation`,
    `setDiaryTrackingItem`, `setDiaryTrackingItemsMessage`, `createMissingDailyNote`.
- obsidian-sync:
  - `src/diary-tracking-items/diaryTrackingItems.ts`: `readDiaryTrackingItemsState({ date, person })`,
    `readDiaryTrackingItemExplanation`, `setDiaryTrackingItem`, `setDiaryTrackingItemsMessageId({ person })`,
    `readDiaryTrackingItemsMessagePeopleOfDay`.
  - `src/diary-tracking-items/watchDiaryTrackingItemsMessages.ts`: watches the daily notes of today and
    yesterday and posts `{ date, person }` to cluster-helper for each person with a message, each person
    apart, with a retry after 5 s.
  - Routes: `src/server/registerDiaryTrackingItemsRoutes.ts` (`GET /diary-tracking-items`,
    `GET /diary-tracking-items/explanation`, `POST /diary-tracking-items/value`,
    `PUT /diary-tracking-items/message`) and `src/server/registerDailyNoteRoutes.ts` (`POST /daily-notes`),
    allowed only to cluster-helper (`src/server/MTLS_CLIENTS.ts`), registered in
    `src/server/registerVaultRoutes.ts`; the watcher starts in `src/server/runVaultServer.ts`.
- senaev-utils: `obsidianDailyNotes/diaryTrackingItemsMessage.ts` (state types, message property
  `telegram_diary_tracking_items_message-<person>`, `readDiaryTrackingItemsMessagePeople`),
  `obsidianDailyNotes/diaryTrackingSettings.ts` (`diary_tracking-*` settings, `DIARY_TRACKING_DEFAULT_PERSON`),
  and the Bot API helpers in `utils/TelegramApi/`: `pollTelegramMessages.ts` (long polling with
  `onMessage` and `onCallbackQuery`, already used by `llm-workspace-telegram-login/src/main.ts`),
  `createTelegramRichMessage.ts`, `editTelegramRichMessage.ts`, `deleteTelegramMessage.ts`,
  `answerTelegramCallbackQuery.ts`.
- n8n: `provisioning/helm/senaev-com/config/n8n/workflows/diary-tracking-items-reminder.json` calls
  `{{ $env.CLUSTER_HELPER_URL }}/diary-tracking-items/send` with `{ date }` at 20:00 Europe/Madrid over
  mTLS, and on an error posts to the cluster chat. `cluster-helper/src/diaryTrackingItems/diaryTrackingItemsWorkflow.test.ts`
  checks the workflow. n8n has an mTLS client certificate (`provisioning/helm/senaev-com/templates/n8n.yaml`).
- Today's daily notes keep `telegram_diary_tracking_items_message-senaev` with the id of a message of the
  old bot in the group of `senaev`.

### Steps

Each step is one pull request, up to about 250 changed lines; split a larger one.

- [ ] **Move the message and reminder code to senaev-utils, without a change of behavior.**
  `diaryTrackingItemsMessage.ts`, `diaryTrackingItemsReminder.ts` and their tests move from
  `cluster-helper/src/diaryTrackingItems/` to `senaev-utils/src/obsidianDailyNotes/` (or a new
  `senaev-utils/src/diaryTrackingReminder/`), and cluster-helper imports them from there. The reminder
  logs through `logger` of cluster-helper today: give it a logger parameter. A move only, so it is its own
  pull request (AGENTS.md, Implementation).
- [ ] **Person notes.** obsidian-sync reads the people: every `@<person>.md` with
  `diary_tracking-telegram_chat_id` (an integer; group ids are negative), the person being the name
  without `@`, valid by `isDiaryName`. Put the reader in senaev-utils next to `diaryTrackingSettings.ts`
  (frontmatter in, `{ person, telegramChatId }[]` out, with `onInvalid`), and read the notes in
  obsidian-sync the way `readDailyContentSource` reads the item notes. Tests: a valid note, a note without
  the property, an invalid name, two notes with the same chat. After the merge, with the owner's consent,
  add `diary_tracking-telegram_chat_id: <id>` to `_people/@senaev.md` and `_people/@<wife>.md` (ids from
  `diaryTrackingSenaevChatId` and `diaryTrackingWifeChatId` in `global-values.yaml`) with
  `obsidian-patch`, and show the owner the diffs.
- [ ] **The bot token in obsidian-sync.** `TG_TOKEN_DIARY_TRACKING_BOT` from the secret
  `senaev-com-kv-secrets` as an env var of obsidian-sync (`provisioning/helm/senaev-com/templates/obsidian-sync.yaml`,
  like the keys of cluster-helper in `cluster-helper.yaml`; check that `external-secret.yaml` maps the
  key), read with `requireEnv` in obsidian-sync. The Vault key exists.
- [ ] **The reminder in obsidian-sync.** In obsidian-sync:
  - A `DiaryTrackingItemsVault` over the local vault (the functions of `diaryTrackingItems.ts` and the
    daily note creation of `registerDailyNoteRoutes.ts`), and a `DiaryTrackingItemsChat` for the new bot
    and a chat id.
  - One reminder for each person note with a chat. Read the people at the start and again before each
    send, and keep the reminders of a person who stays, so their `runInOrder` queues are kept.
  - `pollTelegramMessages` with the new token and `onCallbackQuery`: a press is routed by the chat of
    its message to the reminder of that chat; a press from another chat gets "Unknown button".
    `onMessage` ignores the messages of the groups.
  - The watcher calls `noteChanged` of the person's reminder directly instead of posting to
    cluster-helper.
  - `POST /diary-tracking-items/send` on obsidian-sync, allowed to n8n only (add `N8N` from
    `senaev-utils/src/utils/mtls/MTLS_CLIENTS` to a new caller list in `src/server/MTLS_CLIENTS.ts`),
    with the same answer as the route of cluster-helper. n8n needs the URL of obsidian-sync (an env var
    like `CLUSTER_HELPER_URL` in `n8n.yaml`); change the workflow to call it and update its test.
  - The day of the switch needs no care (the owner's decision of 2027-01-02): the new bot cannot edit
    the messages of the old bot, so that day's old message keeps buttons that no longer work, and that
    is accepted. The reminder of the wife starts with this step: her first message at the next 20:00.
  - Verify after the deploy: the logs of obsidian-sync (polling started, no errors), a message in each
    group at 20:00, a press in each group sets the value in the daily note and edits the message, a
    change in Obsidian edits the message.
- [ ] **Remove the old path.** From cluster-helper: the reminder, the chat, the routes, the
  `obsidianSyncApi` diary calls, the callback routing of diary buttons in `processTelegramWebhookData.ts`,
  `DIARY_TRACKING_*_CHAT_ID` in `env.ts`, the template and `ignoredChatsWhitelist.ts`, and their tests.
  From obsidian-sync: the routes only cluster-helper used for this (`registerDiaryTrackingItemsRoutes.ts`,
  `registerDailyNoteRoutes.ts` if nothing else calls `POST /daily-notes`; check first) and the
  `clusterHelper` client of the watcher if nothing else uses it. From `global-values.yaml`: the two chat
  ids. Check with `grep` that nothing else reads them.

### Risks

- While obsidian-sync is stopped, presses wait: Telegram keeps updates for 24 hours and gives them at
  the next poll. But `pollTelegramMessages` confirms a batch before it handles it and does not repeat a
  failed handler (its test "reports a failing handler, does not repeat the message and goes on"), so a
  press that fails, or that was fetched when the process stopped, is lost. This is as today with the
  webhook: the error is logged, and the person presses again. Do not add a retry for it.
- If obsidian-sync is down at 20:00, n8n gets an error and reports it to the cluster chat, as now.

## Verification

- A check note with a missing or broken section fails validation with its line; every existing check note passes.
- The Telegram message lists the empty checks and scores of the day; a button press sets the value in the
  daily note, and the message shows the new state.
- The wife's scores appear only in her chat; her button presses set her properties in the daily note; the
  owner's Telegram message does not show them.
