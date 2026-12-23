# Notify the agent chat when its pull request is merged

- [ ] When a pull request is merged, send a message to the Claude Code or Codex chat that opened it.

## Goal

- An agent opens a pull request from a chat in the Claude app (Claude Code) or the ChatGPT app (Codex).
- When the pull request is merged, the same chat gets a new turn: "PR #N was merged". The agent
  can then report it and do the follow-up: remove the worktree, start the next round.
- One path for both agents. The built-in PR subscription of Claude Code on the web covers only
  Claude Code, so it is not used.

## Context

- Both agents run in the `senaev` LLM workspace, in the same containers as their prompt API
  (`claude-code/`, `codex/`). Remote Control (Claude) and the remote control daemon (Codex) keep
  their sessions in the HOME of the container and run them in `/code`.
- Both CLIs can add a turn to an existing session by its ID:
  - `claude -p --resume <session UUID>`: it works from any folder, and the session keeps its ID
    (local test, [project-worklog.md](project-worklog.md)). A Claude Code session has its ID in
    `$CLAUDE_CODE_SESSION_ID`.
  - `codex exec resume <thread UUID> -` (Codex CLI 0.170.0) takes the same options as
    `codex exec`. The CLI binary holds the name `CODEX_THREAD_ID`, probably the ID of the thread
    in its commands; not checked yet.
- [Prompt API](../../AGENTS.md#prompt-api): only cluster-helper may call it, over mTLS. Its
  contract is in `senaev-utils`, which the images pin from npm, so a change to it takes two pull
  requests.
- [Node shell](../../AGENTS.md#node-shell) runs a command on a node after approval in Telegram.
  On hetzner, `kubectl exec` reaches the containers of the workspace.

## Decisions

- The chat ID goes in the body of the pull request, as a hidden marker:
  `<!-- agent-chat: claude:<UUID> -->` or `<!-- agent-chat: codex:<UUID> -->`.
- First the resume itself, without a public API: `sessionId` in the prompt API, called by hand from
  the cluster-helper pod through node-shell. Only after the test shows where the turn appears, the
  GitHub webhook.
- A resumed turn runs in `/code`, where the chats run, not in `/prompt-api`: the CLIs use the
  folder that they are started in.
- Only a UUID is accepted as the session, so it cannot be read as an option of the CLI.
- The session ID may be public: it is an identifier, not a credential. A turn needs access to the
  container or the mTLS certificate of cluster-helper.
- The marker is not trusted by itself: anyone can copy an ID into the body of a pull request from
  a fork, and the agents run without approvals. So the webhook:
  - acts only when the head branch is in this repository, never on a fork;
  - acts only when the author of the pull request is the owner's account;
  - sends a fixed message with only the repository and the number of the pull request, never its
    title, body or comments.

## Plan

1. ✅ `sessionId` in the prompt API contract (`senaev-utils`) and in the client of cluster-helper.
   PR [#521](https://github.com/senaev/infra.senaev.com/pull/521).
2. ⏳ Both images pin that `senaev-utils`, and their runners resume the session.
   PR [#520](https://github.com/senaev/infra.senaev.com/pull/520).
3. Test through node-shell, see [Verification](#verification). The key question: does the new turn
   appear in the chat on the phone, live or after a reopen, and does the chat go on from it?
4. cluster-helper: a public `POST` route for the GitHub webhook (`pull_request`, `closed` with
   `merged: true`), checked with `X-Hub-Signature-256`. It reads the marker from the body of the
   pull request, applies the rules of [Decisions](#decisions) and calls the prompt API of the
   agent with `sessionId`. Tests cover a fork and another author. Logs only the fields it uses.
   Traefik route in `provisioning/helm/traefik/values.yaml`.
5. `AGENTS.md`: an agent that opens a pull request adds the marker with its session ID.
6. The repository webhook in GitHub (by the user), then a test with a real merge.

## Verification

Step 3, for each agent, after the deploy:

1. Open a new chat in the app and ask the agent for its session ID: `echo $CLAUDE_CODE_SESSION_ID`
   (Claude Code), `echo $CODEX_THREAD_ID` (Codex). Ask it to remember a word.
2. Leave the chat idle. Through node-shell on hetzner, call the prompt API from the cluster-helper
   pod, which holds the certificate that it accepts. The last line is the agent (`claude-code` or
   `codex`), the session and the message:

   ```bash
   kubectl -n senaev-com exec deploy/cluster-helper -c cluster-helper -- node -e '
   const fs = require("fs");
   const [agent, sessionId, prompt] = process.argv.slice(1);
   const read = (name) => fs.readFileSync("/etc/mtls/" + name);
   require("https").request({
     host: "senaev-" + agent + ".senaev-com.svc.cluster.local", port: 8443, path: "/run",
     method: "POST", headers: { "Content-Type": "application/json" },
     key: read("tls.key"), cert: read("tls.crt"), ca: read("ca.crt"),
   }, (response) => { console.log(response.statusCode); response.pipe(process.stdout); })
     .end(JSON.stringify({ sessionId, prompt }));
   ' claude-code <UUID> 'Test: which word did I ask you to remember?'
   ```

3. It prints 200 and the answer as JSON, with the word: the turn ran in that session.
4. In the app: does the chat show the new turn, live or after a reopen? Send one more message: does
   the agent know about the test turn?

## Open points

- ❓ Does the turn show in the app, and does the live chat go on from it (Remote Control and the
  Codex daemon keep the session in memory)?
- ❓ A turn while the chat is busy: the two processes may write the session at the same time.
- ❓ The prompt API runs one prompt at a time and answers 409 during another run, for example a job
  search round of up to 60 minutes. The webhook needs a retry, or the notification is lost.
- ❓ Is `CODEX_THREAD_ID` the ID that `codex exec resume` takes?
