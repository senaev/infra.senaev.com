# 2026-11-19 — Codex server for the ChatGPT app

- [x] Run Codex (ChatGPT subscription) in a container of the `senaev` LLM workspace, work on the shared `/code` folder, and drive it from the ChatGPT mobile app, like the Claude Code container.

## Goal

- A new container `codex` in the `senaev` LLM workspace, next to `claude-code`.
- The ChatGPT mobile app (Codex) connects to it with Codex remote control.
- It works on the shared `/code` volume (`projects/<repo>` and `worktrees/<repo>/<branch>`).
- It runs without approvals. The container is the sandbox.
- The login is renewed from the same Telegram account and chat as Claude Code.

## Context

- Codex CLI 0.170.0 (2026-11-19) has `codex remote-control`, marked `[experimental]`: `start`, `stop`, `pair` and `--no-daemon`. Docs: https://learn.chatgpt.com/docs/developer-commands?surface=cli. The official mobile docs describe only pairing from the desktop app (macOS, Windows): https://learn.chatgpt.com/codex/mobile.
- The server opens one outbound WebSocket to `wss://chatgpt.com/backend-api/wham/remote/control/server`. The pod needs no Ingress.
- Remote control requires a ChatGPT login. The source rejects API keys: "remote control requires ChatGPT authentication; API key auth is not supported".
- `codex login --device-auth` works without a browser on the host: it prints `https://auth.openai.com/codex/device` and a one-time code. Nothing goes back through stdin.
- The device name on the phone is the hostname.
- `CODEX_HOME` (`~/.codex`) holds the login (`auth.json`), the remote control enrollment (SQLite) and the sessions.
- Codex reads `AGENTS.md` from the git root down to the working folder, plus `~/.codex/AGENTS.md`. `/code` is not a repository, so `/AGENTS.md` is not read.
- `codex remote-control pair` prints a short manual pairing code (`ABCD-EFGH`). It talks only to the managed daemon, not to a `--no-daemon` server. It is unknown whether the phone needs this code, or shows the server by itself for the same account.
- The managed daemon calls `ps` (missing in `node:*-slim`) and updates itself on a schedule.
- The local test and the source reading are in [project-worklog.md](project-worklog.md).
- The Claude Code setup this follows: [`2026-11-15-18-42-claude-code-remote-control`](../2026-11-15-18-42-claude-code-remote-control/README.md).

## Decisions

- Component `codex` (`templates/llm-workspace/_codex.tpl`), image `codex/` (`ghcr.io/senaev/codex`). Hostname `senaev-codex`.
- HostPath `/k3s-cluster/volumes/codex` mounted as `HOME` (`/home/codex`).
- Foreground server: `codex remote-control --no-daemon`, the main process of the container. The version stays pinned, and Kubernetes restarts it.
- `start.sh` writes `config.toml` on each start: `approval_policy = "never"`, `sandbox_mode = "danger-full-access"` (bubblewrap does not run in an unprivileged pod), no update check, `/code` trusted. It links `/AGENTS.md` as `~/.codex/AGENTS.md`.
- The default model of Codex. The phone picks the model per task.
- Git as in Claude Code: `GH_TOKEN` in env, SSH key only in the `ssh-agent` sidecar.
- First login by hand (`kubectl exec`), Telegram later.

## Status

✅ Done on 2026-11-20: the ChatGPT app (Android) drives Codex on the server through remote control; the bot logs Codex in (`/codex_auth`) and pairs devices (`/codex_pair`); Codex gets the MCP connectors of the ChatGPT account.

## Plan

1. ✅ Project, image and chart; first manual login. PR [#239](https://github.com/senaev/infra.senaev.com/pull/239). Logged in on 2026-11-20.
   - `codex/Dockerfile`: the tools of the Claude Code image plus `procps`, `@openai/codex@0.170.0`.
   - `codex/start.sh`: config, instructions link, wait for the login (`codex login status`, every 30 seconds), then `exec codex remote-control --no-daemon`.
   - `AGENTS.md`: a Codex section.
   - `_codex.tpl`: Deployment (one replica, `Recreate`), ExternalSecret with the git keys, `ssh-agent` sidecar, NetworkPolicy with no ingress; `codex.enabled` in the schema and in `senaev`.
   - After the deploy, log in:
     `kubectl -n senaev-com exec -it deploy/senaev-codex -c codex -- codex login --device-auth`
2. ✅ Make the server connect. After the login, each start ends with `Remote control is enabled on senaev-codex but the connection is errored.` and the container restarts. With the remote control log (`RUST_LOG`, PR [#244](https://github.com/senaev/infra.senaev.com/pull/244)) the cause is `HTTP 403 ... {"detail":"Multi-factor authentication required"}` at `/wham/remote/control/server/enroll`. Fix: turn on MFA in the ChatGPT account, then log in again.
3. ✅ Connect the phone (PRs [#256](https://github.com/senaev/infra.senaev.com/pull/256), [#257](https://github.com/senaev/infra.senaev.com/pull/257)): remote control runs in the Codex daemon; `/codex_pair` in the bot sends a code for Pair manually (Codex → Connect computer → Start pairing). It needed MFA on the ChatGPT account (2026-11-20); the user paired the Android app on 2026-11-20, and the enrollment survives restarts.
4. ✅ Telegram login in the same chat (PRs [#248](https://github.com/senaev/infra.senaev.com/pull/248), [#251](https://github.com/senaev/infra.senaev.com/pull/251): `/codex_auth` shows the status and a logout button when logged in; tested by the user on 2026-11-20, with the same bot, decision of the user on 2026-11-20). One process reads the updates of a bot, so the `telegram-login` container of claude-code also logs Codex in: the template mounts `/k3s-cluster/volumes/codex` there with `CODEX_HOME`, and the claude-code image gets the same pinned `codex` CLI.
   - `/codex_auth` runs `codex login --device-auth` and sends the link and the one-time code. The CLI needs no answer: it waits until the code is entered on the page, then exits. The bot checks exit code 0, the text `Successfully logged in` and `codex login status`, then sends `✅ Codex is logged in.`; otherwise the reason (the code expires after 15 minutes).
   - Every 10 minutes: when `codex login status` says logged out, the bot starts a login by itself, once for each time the login is lost.
   - The Codex container runs again with `codex.remoteControl: false`: it waits for the login, then only sleeps.
5. ✅ With the ChatGPT login, Codex gets the account's MCP apps through the host-owned `codex_apps` server (feature `apps`, on by default). Cluster-helper logged `obsidian-read` from `codex exec`. Node Shell was added to the account and verified from Codex with live Telegram-approved commands on 2026-11-29. Telegram is missing: it is not a connector in the ChatGPT account; add it there to get it in Codex. [Node Shell verification](../2026-11-15-10-44-approved-node-commands/README.md#verification)
6. `AGENTS.md`: keep the Codex section current with each step (added in step 1).

## Open points

- ✅ The phone needs the manual pairing code: `/codex_pair`, then Pair manually in the app.
- ❓ How long does the ChatGPT login last, and does it refresh by itself?
- ❓ Remote control is experimental: the protocol can change between versions. Raise the pin only after a test.
- ❓ Yolo mode plus the git token in the pod: the same risk as in Claude Code.

## Verification

- `codex login status` in the pod shows the ChatGPT login.
- The pod log shows `This machine is available for remote control as senaev-codex.`
- The ChatGPT app (Codex) shows `senaev-codex`. From the phone: "run `id; pwd; ls /code`" runs with no question, in `/code`, and sees the repositories of the other containers.
- Codex knows the workspace instructions (ask it about the layout of `/code`).
- A pod restart keeps the login and the connection.
- `npm run check:helm`, and `npm run test:smoke` after the deploy. The Datadog logs of the pod show no restart loop.

## Result

Done on 2026-11-20. The ChatGPT app on Android drives Codex on the server through remote control, like Claude Code with the Claude app.

- The `codex` component of the `senaev` workspace runs the Codex app-server daemon with remote control (`codex.remoteControl: true`), with the ChatGPT login of the user in `/k3s-cluster/volumes/codex`.
- The Telegram helper of claude-code (same bot and chat) logs Codex in with `/codex_auth` (status, logout and renewal) and pairs devices with `/codex_pair`. Its commands for Claude Code became `/claude_auth` (status, renew, logout) and `/claude_mcp`.
- Codex gets the MCP connectors of the ChatGPT account (Obsidian, Code Tools, Grafana, Datadog, Gmail, Node Shell) through OpenAI's host-owned apps server; nothing to configure in the container.
- PRs: #239, #244, #246, #248, #250, #251, #252, #253, #256, #257 and this one.

Causes found on the way:

- The enrollment of the server needs MFA on the ChatGPT account (`HTTP 403 ... "Multi-factor authentication required"`); `codex exec` and the login work without it.
- The foreground server exits on its first failed connection, so the container restarted in a loop; the daemon retries by itself.
- `codex remote-control pair` talks only to the daemon, whose real control socket is in `/tmp/codex-daemon-0` with a symlink in CODEX_HOME: that folder is shared with the helper and must be 0700.
- The daemon copies the CLI once and keeps it; `start.sh` deletes the copy and the files that block a new one on each start, so the pinned version of the image takes effect.

Open points:

- How long the ChatGPT login lasts, and whether it refreshes by itself: the helper starts a login by itself when it is lost.
- Remote control is experimental: raise the pinned Codex version (both Dockerfiles) only after a test.
- No approvals in the container, with the git token in its env: the same risk as in Claude Code.
- Not done, possible next steps: a prompt API for n8n in the codex container; a ChatGPT connector for the Telegram MCP; a quieter daemon check (one `dropping message for disconnected connection` warning a minute).
