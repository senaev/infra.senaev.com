# Worklog

## 2026-12-30 21:01 — The workflow cancels a superseded deploy

#747 made `notify-telegram` show `skipped` and `cancelled` as "⏭️ skipped". In #749 the user changed
`deploy.yml`: when a newer commit is on `main`, `sync-provisioning` posts "⏭️ skipped" to the cluster
chat and cancels its own run before the sync. The first two merges close together will test it.

## 2026-12-30 16:51 — A replaced deploy is reported as skipped

A newer commit on `main` can stop a deploy. When the run had already built its images, the step
"Reject superseded revisions" failed it, and the chat got "❌ Deploy failed". Step 15 of the plan:
the step cancels its own run instead, cluster-helper names a cancelled deploy `deploy-skipped`, and
the workflow posts "⏭️ skipped" to the cluster Telegram chat. The user decided that cluster-helper
does not post deploy messages to Telegram, because it may be down during a deploy, so a run that
GitHub cancels while it waits still has no Telegram message.

## 2026-12-30 11:17 — Claude Code chats still get their messages; project done

Since the deploy of #711, cluster-helper chooses the agent by the marker. No Claude Code chat had a
message after that, so a Claude Code chat opened PR #715 as the test and got:

```
🤖 GitHub Actions: 👌 Codex found no problems: pull request senaev/infra.senaev.com#715, commit c79fafd1.
```

All events use the same routing, so one message is enough for this check. It was the last open step
of the project.

## 2026-12-30 10:49 — All five GitHub notifications reach the originating Codex chat

PR #713 used the marker printed by its updated script in a live Codex chat. The Codex review and
checks-passed messages appeared in that same chat after the active turn ended. The merge and
approval messages arrived in that order after GitHub merged the approved pull request. The deploy
message arrived after Deploy run `52733961005` succeeded.

The live Claude Code recheck is pending. The shared route and cluster-helper tests exercise the
Claude Code ID and sender.

## 2026-12-30 10:41 — The Codex endpoint and GitHub routing are deployed

PR #710 added `/chat-message` to Codex and switched Claude Code to the shared route. PR #711
made cluster-helper send GitHub events to the agent named in the marker. Both deployments passed
the smoke tests. Monitoring showed one available replica for each affected service and no
container restarts after either rollout.

## 2026-12-30 08:51 — The shared chat route is published

PR #708 merged and deployed. npm published `senaev-utils@1.0.0-ci.52714432366.1`. Codex and Claude
Code pin that version for `/chat-message`. Codex sends messages with `codex queue --resume` over the
managed daemon's Unix socket, so it can wake the chat after a restart.

## 2026-12-30 08:34 — `--resume` wakes the Codex chat after a restart

The user approved a Node Shell request to restart `senaev-codex`. The rollout succeeded and the
replacement daemon queued an ordinary message at 08:32:43. It remained pending for more than a
minute. Codex queued a second message with `--resume` at 08:34:28. The same chat took both messages:

```
08:34:30.631  user       After restart: which word did I ask you to remember?
08:34:31.849  assistant  FLAMINGO
08:34:32.130  user       After restart with resume: which word did I ask you to remember?
08:34:33.580  assistant  FLAMINGO
```

The user confirmed that the messages and the answer appeared in the ChatGPT app.

Use `codex queue --resume` for notifications so an open or unloaded chat can handle them. This test
sent messages after the new daemon was ready. It did not test delivery during the restart itself.

## 2026-12-30 08:31 — A busy Codex chat takes the queued message on its next turn

Codex started a 61-second shell command in the FLAMINGO chat, then ran `codex queue` for the same
thread as soon as the shell command started. The command accepted the message immediately. The
thread transcript showed this order:

```
08:31:27.380  assistant  READY IN FLAMINGO CHAT
08:31:27.705  user       Same-chat busy test: which word did I ask you to remember?
08:31:29.870  assistant  FLAMINGO
```

## 2026-12-30 08:30 — First busy test ran in two different Codex chats

The daemon accepted the busy-test message six seconds after a 90-second command started. The
user's screenshots showed that the command ran in a new chat. The FLAMINGO chat received the
queued message and answered `FLAMINGO`, so this only confirmed idle delivery again.

## 2026-12-30 07:57 — A queued message reaches an idle Codex chat

In a second chat in the ChatGPT app on `senaev-codex`, the user asked the chat to remember
FLAMINGO and print `CODEX_THREAD_ID`. It printed a UUID. From the first chat, Codex ran
`codex queue --thread <UUID> --message 'Test: which word did I ask you to remember?'`.
The command reported that it queued the message. The user's screenshot showed the message
and the answer `FLAMINGO` in the same chat. The command did not need `--resume`.

## 2026-12-30 07:45 — Handoff to Codex; `codex queue` can be the way to a Codex chat

The user has ChatGPT tokens again and continues the project in ChatGPT (Claude Code chat,
2026-12-30). The remaining work is in "Messages to Codex chats" of the README.

Codex CLI 0.170.0, the version of the image, installed in a temporary folder without a login:

```
$ codex queue --help
Queue a message for an existing session
Usage: codex queue [OPTIONS] --thread <THREAD> --message <TEXT>
      --resume
          After queueing, try to resume the thread on the local daemon or selected --remote server.
...
$ codex queue --thread 00000000-0000-4000-8000-000000000000 --message hi   # exit 1
Error: failed to queue session message: thread/queue/add failed: ... no rollout found for thread id 00000000-0000-4000-8000-000000000000 (code -32603)
```

So an unknown chat gives an error, and no new chat. The binary also has this text: "cannot queue
through an embedded app server while a local app-server daemon is running; remove configuration
overrides or use --remote". Delivery to a real chat is not tested.

## 2026-12-28 10:02 — Checks and Codex reviews reach the chat

PR #672 was the first pull request after the workflow of #624 and the reader of #623. Its chat got
both new messages, still with the old wording, and after the deploy the first one with the new
wording:

```
🤖 GitHub Actions: 👌 Codex reviewed pull request senaev/infra.senaev.com#672: no findings. Commit: 2adca6cd.
🤖 GitHub Actions: 🟢 The checks of pull request senaev/infra.senaev.com#672 passed. Commit: 2adca6cd.
🤖 GitHub Actions: ✅ Deployed: pull request senaev/infra.senaev.com#672.
```

## 2026-12-28 09:17 — The messages start with what happened

The user asked in the Claude Code chat (2026-12-28) for messages that first tell what happened and
then the pull request. All of them now have one structure:

```
🤖 GitHub Actions: 🔀 Merged: pull request <repository>#<number>.
🤖 GitHub Actions: 🟢 Checks passed: pull request <repository>#<number>, commit <8 characters>.
```

## 2026-12-24 09:10 — Codex reviews and the checks of a pull request

The user asked in the Claude Code chat (2026-12-24) for a message when a Codex review is done or
cancelled, and agreed to add the checks of the pull request.

Codex has no cancelled state in its comments. It keeps one summary comment in a pull request and
edits it; a hidden JSON in it has the commit, `status` and `has_any_findings`. The states of these
comments since 2026-10-15:

```
272 "has_any_findings":false,"has_unresolved_findings":false,"status":"completed"
  1 "has_any_findings":null,"has_unresolved_findings":null,"status":"running"
  1 "has_any_findings":true,"has_unresolved_findings":false,"status":"completed"
 15 "has_any_findings":true,"has_unresolved_findings":true,"status":"completed"
```

13 other comments were errors (no account, no environment, "Something went wrong"), and only these
have no HTML comment that starts with `codex-`. So a new comment without one means a failed review.

A local run of the reader on the real comment and the real checks of #622 gave `codex-review-clean`
and `checks-passed`; the same comment without a change in the review gave nothing.

The user proposed to name the reviewed commit in the message: a result of an older push can come
after a new push. The messages about checks and reviews end with the short commit.

The user then asked not to send a result of an older commit at all (2026-12-24). The checks already
worked so. The event of a comment does not have the newest commit of the pull request, so the
workflow adds the pull request as `commentPullRequest`. The error comments of Codex name no commit,
so these are always sent.

## 2026-12-24 08:20 — The new workflow runs; failed and cancelled deploys seen for real

The user merged the new workflow (PR #621). Its first two runs, the merge of #621 and its deploy,
answered `{"status":"skipped"}`: the user opened that pull request, so it has no chat. The pull
request that removes the old format is the first one that gets its messages through the new workflow.

PRs #620, #617 and #619 were merged within two minutes. The chat got "failed" for #620 (its image
builds stopped because `main` had a newer commit), "cancelled" for #617 and "succeeded" for #619,
whose deploy included all three.

Decision (user, in the Claude Code chat, 2026-12-24): keep it like this. Rejected as too complicated:
a "replaced by a newer deploy" message, and the result of the newer deploy for every pull request in
it.

## 2026-12-24 07:20 — The workflow will only forward the events

The user proposed in the Claude Code chat (2026-12-24) to send the description of the pull request
and to parse it in cluster-helper. The agent proposed to forward the whole event, and the user
agreed. Why: the agent cannot push workflow files, so the user pastes each change of them by hand;
the rules become tested TypeScript instead of shell in YAML. The cost: text that other people write
reaches cluster-helper. It is only searched for the marker, never logged or sent to a chat.

## 2026-12-23 22:05 — The result of a deploy reaches the chat

PR #608 was merged at 21:59:12. Its Deploy run ended at 22:01:44, the notify run took from 22:01:46
to 22:02:01, and the chat that opened the pull request got:

```
🤖 GitHub Actions: The deploy of pull request senaev/infra.senaev.com#608 succeeded.
```

Only the message of a successful deploy is tested with a real run. For a failed and a cancelled one,
the script of the workflow ran locally with a fake `curl` and made the right event.

Decision (user, in the Claude Code chat, 2026-12-23): `AGENTS.md` tells the agents not to monitor a
deploy but to wait for the message. A chat that gets no messages, as in Codex, still waits in the
background.

## 2026-12-23 19:15 — The chat also gets the result of the deploy

The user asked in the Claude Code chat (2026-12-23) for a message when the checks on `main` passed
after a merge, and agreed to messages for a failed and a cancelled deploy too. The Deploy run holds
both the checks and the deploy. Of its last 100 runs on `main`, 90 succeeded, 10 failed and none was
cancelled.

## 2026-12-23 18:55 — Approvals reach the chat too; Codex waits

The user approved PR #601 at 18:49:39 and auto-merge merged it at 18:49:42. The workflow runs ended
at 18:49:55 (approval) and 18:50:00 (merge), and the chat that opened the pull request got both, in
this order:

```
🤖 GitHub Actions: Pull request senaev/infra.senaev.com#601 was approved.
🤖 GitHub Actions: Pull request senaev/infra.senaev.com#601 was merged.
```

The second one came while the chat was working and joined the running turn. Both came before the
deploy restarted the container, so a message during a restart is still not tested.

Decisions (user, in the Claude Code chat, 2026-12-23):

- No `CODEOWNERS` file. `main` needs one approval from an account with write access, and the owner
  is the only collaborator.
- Codex waits until there are tokens for the test.

## 2026-12-23 18:40 — A real merge reaches the chat; approvals are next

PR #599 was merged at 18:33:58. The workflow ran from 18:34:01 to 18:34:16, and the chat that opened
the pull request got:

```
🤖 GitHub Actions: Pull request senaev/infra.senaev.com#599 was merged.
```

The user asked in the Claude Code chat (2026-12-23) for the same message when a pull request is
approved.

## 2026-12-23 18:30 — Agents add the marker with a script

PR #596 is deployed. From outside the cluster, `/github/event` rejects a call without a token and
with a fake one:

```
no token: 401
fake token: {"error":"Unauthorized"} 401
```

`scripts/agent-chat-marker.sh` prints the marker of the current Claude chat, and nothing elsewhere.
One sentence in `AGENTS.md` tells the agents to use it (proposed by the agent, the user decides in
the pull request).

## 2026-12-23 18:09 — Messages from GitHub have a prefix

The user asked in the Claude Code chat (2026-12-23) for a prefix with a robot emoji on every message
from GitHub Actions, and for a note about it in `AGENTS.md`. The route adds `🤖 GitHub Actions:` to
the message of every event. The app shows such a message like a message of the user, so the note also
says that it is never an approval.

## 2026-12-23 16:30 — One route for all events of GitHub

The user asked in the Claude Code chat (2026-12-23) for a general route instead of one for merged
pull requests: `/github/event` with the name of the event in the body. So the token check no longer
asks for a `pull_request` workflow: any workflow in a repository of `senaev` may call the route.

## 2026-12-23 16:15 — GitHub Actions proves itself with OIDC; the author is the bot

Decisions (agent):

- cluster-helper checks the OIDC token of GitHub Actions with `jose`, which it already has. There is
  no secret to store, and a workflow of a pull request from a fork gets no token.
- The author rule of the plan was wrong: the pull requests of the agents are opened by the GitHub
  App `bot-senaev-com[bot]`, not by the account of the owner, so no message would be sent.

## 2026-12-23 16:10 — A message reaches a Claude chat through cluster-helper

PR #595 is deployed. `POST /chat-message` from the cluster-helper pod to a new idle chat printed:

```
200
{"status":"ok"}
```

The app showed the message at once, and the chat answered with the word that it had to remember.
That chat ran in `auto` mode, which takes such messages also without the new setting. So the test
was repeated with `claude -p --cloud` on the chat with `bypassPermissions` that had held the message
before. Its process was stopped; the message started it, and it answered this message and the two
older ones:

```
received test 3
received test 4
received test 5
```

## 2026-12-23 15:14 — Claude chats accept messages; a separate API sends them

The user agreed in the Claude Code chat (2026-12-23) to `crossSessionInbound: accept` for all Claude
chats of the container, after an explanation of the risk. The user also rejected the PR subscription
of Claude Code again: it cannot send other events to a chat later. The trigger is a GitHub Actions
workflow, as the user first asked, not a repository webhook.

## 2026-12-23 15:09 — A resumed turn does not reach a Claude chat, a cloud message does

Three tests on one idle chat of the Claude app (Claude Code 2.1.325):

1. The prompt API with `sessionId`, from the cluster-helper pod: 200 and the right word, but the
   app did not show the turn, also after a reopen, and the live chat did not know about it.
2. The `send_message` tool of a Claude session, to the `session_...` ID: the app showed the message
   and the chat answered.
3. `claude -p "..." --cloud session_... --output-format json` in the container: it printed
   `"ok":true` in 1.3 s, but the chat held the message. Its event:

   ```
   "cause":"no-mode-asserted", ... "state":"held","subtype":"peer_message_hold"
   ```

The chat runs with `bypassPermissions`, and the command does not say that its sender does too. For
this case the docs name an approval or `crossSessionInbound: accept`.

## 2026-12-23 13:27 — No resume command: the prompt API resumes the session

The user pointed out in the Claude Code chat (2026-12-23) that the webhook gives JSON and
cluster-helper calls the prompt API with JSON, so no command line has to be parsed. The command
`resumeSession.ts` existed only for the test through node-shell. It is removed from this pull
request before the merge; the test calls the prompt API from the cluster-helper pod instead, the
same way as the webhook will.

PR #521 (`sessionId` in the contract) is merged. The runners now pass it to the CLIs. The
throwaway session of the first test shows that a resumed turn runs in the folder of the caller,
so the runners start it in `/code`:

```
      6 "cwd":"/code"
     20 "cwd":"/tmp/rs-a"
      4 "cwd":"/tmp/rs-b"
```

## 2026-12-23 13:18 — Session IDs may be public; the webhook does not trust the marker

The user asked in the Claude Code chat if session IDs may be visible in the pull requests of a
public repository, and agreed to the answer (2026-12-23): keep the marker in the body, because the
ID gives no access by itself. The risk is a copied ID in a pull request from a fork, so the
webhook ignores forks and other authors, and sends a fixed message without text from the pull
request. Rejected: a private registry of pull request → session in cluster-helper. It needs one
more endpoint and storage, and hides only which pull requests came from the same chat.

## 2026-12-19 12:03 — Resume CLI in both images; project created

The user asked (in the Claude Code chat, 2026-12-19) for a project and, in the same pull request,
the infrastructure to resume a session with a message without a public API, to test it through
node-shell. It should work for Codex as well as Claude Code, so the built-in PR subscription of
Claude Code on the web is not used.

Decision (agent, 2026-12-19): no change to `senaev-utils` in this PR. The images pin it from npm,
so a change there needs a publish first. The argument parser is a copy in each image until step 3
moves it to `senaev-utils` together with `sessionId` in the prompt API contract.

`claude -p --resume` from another folder, on a throwaway session, in the claude-code container
(Claude Code 2.1.325):

```
sid=98c99010-0d60-436d-b52a-4b126a0b7fd3
{"result":"PELICAN","session_id":"98c99010-0d60-436d-b52a-4b126a0b7fd3","is_error":false}
```

The resume works from any folder and keeps the session ID. The new CLI on the same session:

```
$ tsx prompt-api/resumeSession.ts 98c99010-0d60-436d-b52a-4b126a0b7fd3 "Which word did I ask you to remember? One word."
{
  "result": "PELICAN",
  "isError": false,
  "durationMs": 5588,
  "numTurns": 1,
  "costUsd": 0.08036026
}
$ tsx prompt-api/resumeSession.ts --help x   # exit 2
Usage: resumeSession.ts <session UUID> <message up to 100000 characters>
```

`codex exec resume --help` (0.170.0) lists `--json`, `--skip-git-repo-check`,
`--dangerously-bypass-approvals-and-sandbox`, `--output-schema` and `[SESSION_ID] [PROMPT]`, with
`-` for stdin. The Codex binary holds the strings `CODEX_THREAD_ID` and `CODEX_SESSION_ID`. Codex
is not logged in here, so its resume is tested only through node-shell.
