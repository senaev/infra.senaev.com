# Notify the agent chat when its pull request is approved, merged or deployed

- [x] When a pull request is approved, merged or deployed, send a message to the Claude Code or Codex chat that opened it.

It works for both agents, also for the checks and the Codex review of a pull request. See
[the worklog](project-worklog.md).

## Goal

- An agent opens a pull request from a chat in the Claude app (Claude Code) or the ChatGPT app (Codex).
- When the user approves the pull request, when it is merged, and when its deploy ends, the same chat
  gets a message. The agent can then report it and do the follow-up (remove the worktree, verify the
  deploy, start the next round), and does not monitor these events itself.
- One path for both agents, which can later send other events to a chat too. The built-in PR
  subscription of Claude Code covers only Claude Code and only pull requests, so it is not used.

## Context

- Both agents run in the `senaev` LLM workspace, in the same containers as their
  [prompt API](../../AGENTS.md#prompt-api) (`claude-code/`, `codex/`). Only cluster-helper may call
  it, over mTLS.
- The history of a Claude chat is in the cloud, and its live process keeps it in memory. A turn that
  `claude -p --resume <UUID>` adds to the local session is not visible in the app or to the chat
  ([project-worklog.md](project-worklog.md)). So `sessionId` of the prompt API does not reach a
  Claude chat.
- `claude -p --cloud <chat ID>`
  ([docs](https://code.claude.com/docs/en/claude-code-on-the-web#send-follow-ups-from-the-cli))
  puts a message in the queue of an existing chat and exits.
- A chat with `bypassPermissions` holds such a message until an approval, unless
  `crossSessionInbound` is `accept`
  ([docs](https://code.claude.com/docs/en/cross-session-messaging#control-inbound-messages)).
- The ID of a Claude chat is `session_...`, not `$CLAUDE_CODE_SESSION_ID`.
  [`scripts/agent-chat-marker.sh`](../../scripts/agent-chat-marker.sh) reads it from
  `~/.claude/sessions/`. The format of these files is not documented, so an update of Claude Code
  can change it.
- `codex queue --thread <thread UUID> --message <text> --resume` (Codex CLI 0.170.0) puts a message
  in the queue of an existing Codex session through the running app-server daemon and wakes the
  session if needed. This worked in a live chat and after a restart of the Codex container.
- `codex exec resume <thread UUID> -` adds a turn to a Codex session in a process of its own. For
  Claude Code, such a turn did not reach the live chat.
- In a live Codex chat, `CODEX_THREAD_ID` is the UUID accepted by `codex queue --thread`.
- [Node shell](../../AGENTS.md#node-shell) runs a command on a node after approval in Telegram.
  On hetzner, `kubectl exec` reaches the containers of the workspace.

## Decisions

- The chat ID goes in the body of the pull request, as a hidden marker:
  `<!-- agent-chat: claude:<session_...> -->` or `<!-- agent-chat: codex:<UUID> -->`.
- Sending a text to a chat is an API of its own, `POST /chat-message`, that knows nothing about pull
  requests. Each event has its own fixed text in cluster-helper.
- All Claude chats of the container accept messages without an approval
  (`crossSessionInbound: accept`). The risk: any other session or login of the owner can then send
  a message to a chat that runs commands without approvals.
- The chat ID may be public: it is an identifier, not a credential.
- The marker is not trusted by itself: anyone can copy an ID into the body of a pull request from
  a fork, and the agents run without approvals. So:
  - GitHub Actions proves itself with its OIDC token, not a shared secret. cluster-helper accepts
    only a token that GitHub signed for `https://api.senaev.com` and for a workflow in a repository
    of `senaev`, and takes the repository from it. GitHub gives no such token to the `pull_request`
    workflow of a fork;
  - cluster-helper acts only when the author of the pull request is `bot-senaev-com[bot]`, the GitHub
    App that opens the pull requests of the agents;
  - an approval counts only from the owner of the repository: the repository is public, so anyone
    can submit an approving review;
  - the message is fixed and has only the repository and the number of the pull request, never its
    title, body or comments.

## Plan

1. ✅ `sessionId` in the prompt API and in both runners. PRs
   [#521](https://github.com/senaev/infra.senaev.com/pull/521) and
   [#520](https://github.com/senaev/infra.senaev.com/pull/520).
2. ✅ Test it on a Claude chat: the turn does not reach the chat.
3. ✅ `POST /chat-message` of Claude Code, and `crossSessionInbound: accept` for its chats.
   PR [#595](https://github.com/senaev/infra.senaev.com/pull/595).
4. ✅ Test it through node-shell, see [Verification](#verification).
5. ✅ cluster-helper: `POST https://api.senaev.com/github/event`, one route for all events of GitHub.
   It makes the message of the event and calls `/chat-message`. The first event is
   `pull-request-merged`. The contract of `/chat-message` is in `senaev-utils`.
   PR [#596](https://github.com/senaev/infra.senaev.com/pull/596).
6. ✅ The trigger: `.github/workflows/notify-agent-chat.yml`. The user adds it, because the token of
   the agent cannot change `.github/workflows/`.
   PR [#598](https://github.com/senaev/infra.senaev.com/pull/598).
7. ✅ Each agent adds the marker of its chat to its pull requests: `scripts/agent-chat-marker.sh` and
   `AGENTS.md`. The merge of this pull request was also the test with a real merge.
   PR [#599](https://github.com/senaev/infra.senaev.com/pull/599).
8. ✅ claude-code takes the contract from the published `senaev-utils` instead of its own copy.
   PR [#601](https://github.com/senaev/infra.senaev.com/pull/601).
9. ✅ The second event, `pull-request-approved`: the route in
   PR [#600](https://github.com/senaev/infra.senaev.com/pull/600), the trigger, added by the user, in
   PR [#602](https://github.com/senaev/infra.senaev.com/pull/602).
10. ✅ The result of the Deploy run on `main` after the merge: `deploy-succeeded`, `deploy-failed` and
    `deploy-cancelled`. The route is in PR [#607](https://github.com/senaev/infra.senaev.com/pull/607).
    The trigger (`workflow_run`), added by the user in
    PR [#609](https://github.com/senaev/infra.senaev.com/pull/609), finds the pull request by the
    merge commit. GitHub can replace a waiting deploy with a newer one: the chat then learns that its
    deploy was cancelled, but not how the newer one ended.
11. ✅ `AGENTS.md` tells the agents to wait for the message instead of monitoring a deploy.
    PR [#608](https://github.com/senaev/infra.senaev.com/pull/608).
12. ✅ The workflow forwards the event of GitHub as it is, and cluster-helper decides what to do with it.
    cluster-helper first accepted both formats
    (PR [#619](https://github.com/senaev/infra.senaev.com/pull/619)), then the user changed the
    workflow (PR [#621](https://github.com/senaev/infra.senaev.com/pull/621)), then the old format was
    removed (PR [#622](https://github.com/senaev/infra.senaev.com/pull/622)).
13. ✅ The end of a Codex review and of the checks of a pull request, so that an agent does not poll
    GitHub after a push. cluster-helper reads the events and `AGENTS.md` lists the messages
    (PR [#623](https://github.com/senaev/infra.senaev.com/pull/623)); the user adds the events to the
    workflow (PR [#624](https://github.com/senaev/infra.senaev.com/pull/624)). Codex can also stay
    silent, so an agent still needs a time limit. Tested with a real pull request, which also changed
    the wording of all messages (PR [#672](https://github.com/senaev/infra.senaev.com/pull/672)).
14. ✅ The same for Codex: [Messages to Codex chats](#messages-to-codex-chats).
15. A deploy that a newer commit replaced is `deploy-skipped`, not cancelled or failed. A newer commit
    stops a deploy in two ways:
    - the run still waits for the one before it: GitHub cancels it;
    - the run already built its images: "Reject superseded revisions" in `sync-provisioning` failed it,
      so the chat got "Deploy failed".

    Now that step cancels its own run, so both end `cancelled`, and cluster-helper reads every
    cancelled deploy as skipped: a deploy cancelled by hand is rare, and the next deploy includes its
    changes too. The second case also posts "⏭️ skipped" to the cluster Telegram chat from the
    workflow. The first has no Telegram message, because no job of the run starts; cluster-helper does
    not post it either, because the deploy messages must not depend on it.
    - cluster-helper: PR [#724](https://github.com/senaev/infra.senaev.com/pull/724).
    - `notify-telegram` shows `skipped` and `cancelled` as "⏭️ skipped":
      PR [#747](https://github.com/senaev/infra.senaev.com/pull/747).
    - `deploy.yml`, changed by the user: PR [#749](https://github.com/senaev/infra.senaev.com/pull/749).
    - The deploy of #733 still reported "Deploy failed": each image build has the same check,
      "Reject stale revisions" in `build-service.yml`, and it failed the run before
      `sync-provisioning`. The user changes it to cancel the run too.

## Messages to Codex chats

Codex uses the existing GitHub workflow, events, and message text. The live test established how
to reach the chat before the code was written.

### Test on a real chat

An agent in the Codex container can run it without node-shell: all Codex chats of the workspace use
the same daemon.

1. The user opens a second chat in the ChatGPT app and sends: "Remember the word FLAMINGO. Then run
   `echo $CODEX_THREAD_ID` and show me the output". The user gives the ID to the agent.
2. While the second chat is idle, the agent runs
   `codex queue --thread <ID> --message 'Test: which word did I ask you to remember?'`.
   Pass only these options: the binary has an error text about configuration overrides while a daemon
   runs.
3. The user looks at the second chat: does the app show the message, and does the chat answer
   FLAMINGO without a reopen? If the message only waits, repeat with `--resume`.
4. Repeat while the second chat is working, and after a restart of the Codex container.
5. Write the results in the worklog. If `codex queue` does not reach the chat, test
   `turn/start` of the app-server protocol through `codex app-server proxy`.

### Changes after the test

1. ✅ Publish the shared chat message contract and route in `senaev-utils`.
   [PR #708](https://github.com/senaev/infra.senaev.com/pull/708/changes)
2. ✅ Add `POST /chat-message` to Codex over mTLS and use the shared route for both agents.
   [PR #710](https://github.com/senaev/infra.senaev.com/pull/710/changes)
3. ✅ Route valid `codex:` markers to `codexClient` in cluster-helper.
   [PR #711](https://github.com/senaev/infra.senaev.com/pull/711/changes)
4. ✅ Print `<!-- agent-chat: codex:<ID> -->` from `scripts/agent-chat-marker.sh`. The script change
   merged after the cluster-helper rollout.
   [PR #713](https://github.com/senaev/infra.senaev.com/pull/713/changes)
5. ✅ Apply the same waiting guidance to both agents in `AGENTS.md`.
   [PR #714](https://github.com/senaev/infra.senaev.com/pull/714/changes)
6. ✅ Verify both agents in live chats. The Codex chat received the checks, review, approval, merge,
   and deploy messages for PR #713. The Claude Code chat that opened
   [PR #715](https://github.com/senaev/infra.senaev.com/pull/715/changes) received the review message
   after the change of the routing, which is the same for all events.

## Verification

Step 4, after the deploy, in a new chat (an older one can still have the old settings):

1. Ask the chat to remember a word and to print its chat ID with `scripts/agent-chat-marker.sh`.
   Leave the chat idle.
2. Through node-shell on hetzner, call the API from the cluster-helper pod, which holds the
   certificate that it accepts:

   ```bash
   kubectl -n senaev-com exec deploy/cluster-helper -c cluster-helper -- node -e '
   const fs = require("fs");
   const [chatId, text] = process.argv.slice(1);
   const read = (name) => fs.readFileSync("/etc/mtls/" + name);
   require("https").request({
     host: "senaev-claude-code.senaev-com.svc.cluster.local", port: 8443, path: "/chat-message",
     method: "POST", headers: { "Content-Type": "application/json" },
     key: read("tls.key"), cert: read("tls.crt"), ca: read("ca.crt"),
   }, (response) => { console.log(response.statusCode); response.pipe(process.stdout); })
     .end(JSON.stringify({ chatId, text }));
   ' <session_...> 'Test: which word did I ask you to remember?'
   ```

3. It prints 200 and `{"status":"ok"}`. This does not prove the delivery: a held message gives the
   same answer.
4. In the app, the chat shows the message and answers with the word.

## Open points

- ✅ A message while the chat is busy joins the running turn. When the process of the chat is
  stopped, the message starts it.
- ✅ A deploy can restart cluster-helper or an agent while a message is on its way. The workflow tries
  for about 100 seconds, and that was enough so far: the messages about the deploys of #672 and #705,
  which restarted cluster-helper, arrived. A longer outage loses the message.
- ✅ `CODEX_THREAD_ID` works with `codex queue`. The chat receives messages while idle and after a
  busy turn. `--resume` wakes the chat after a restart. See [the worklog](project-worklog.md).
- Not tested: a message during the restart of the Codex container. `/chat-message` then answers with
  an error, and the same retries of the workflow cover it.
