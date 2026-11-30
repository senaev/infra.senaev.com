# AGENTS.md

This file provides guidance to any AI coding agent working with this repository.

## What this repo is

Personal infrastructure for `infra.senaev.com` — a distributed K3s cluster across multiple VPS providers, managed via Terraform, Helm, and shell scripts. Includes custom microservices and media server automation.

## Project flow

Create a project only when the user explicitly asks for one, not automatically for
each request or command. Store it in [`projects/`](projects/) as a folder
`YYYY-MM-DD-HH-mm-<short-slug>/`, using the UTC creation date and time.
Keep existing folders unchanged. Follow [`projects/AGENTS.md`](projects/AGENTS.md)
for the folder layout, the main document, the status and the worklog.

## Sensitive nodes: `proxmox`, `senaev-media`, `proxmox-madrid` and `senaev-madrid`

`proxmox` (bare metal) and `senaev-media` (VM 100 on it) are at home, behind the home
router. `proxmox-madrid` (bare metal, Proxmox VE) and `senaev-madrid` (a VM on it) are
in Madrid, behind their own router. There is no remote console and no other way in: they
are reachable only over the tailnet (and each VM also from its Proxmox host over the
LAN). **If we lose network access to them, we cannot recover them remotely, and the
result is an unacceptable loss.**

Be extremely careful with these nodes and their networks:

- Treat any change that can affect their connectivity as high risk: `tailscaled` (restart,
  upgrade, flags, `/etc/default/tailscaled`), firewall, routes, sysctl, network interfaces,
  `k3s-agent` network flags, and anything that touches `tailscale0`.
- Never change two home nodes at the same time. Change one, then confirm that it is
  reachable (`tailscale status` shows `direct`, SSH works) before the next one.
- Never restart `tailscaled` on hetzner (the SSH jump host) while a home node is not
  fully connected: after a restart, peers need the new disco key from the Tailscale
  coordination server, and the home ISP connection to it is unreliable. This caused a
  10-minute outage of senaev-media on 2026-10-05 — see
  [`projects/2026-10-04-k3s-dual-stack-ipv6`](projects/2026-10-04-k3s-dual-stack-ipv6/README.md).
- Tailscale key expiry must stay disabled for every node (admin console, Machines). An
  expired key logs `tailscaled` out; on a home node that means no way in. On 2026-11-04 it
  logged hetzner out and made all workers `NotReady`. `bootstrap-node-networking.sh` fails
  when a node key can expire. A new node needs key expiry disabled right after it joins. See
  [`projects/2026-10-18-16-05-home-development-llm-server`](projects/2026-10-18-16-05-home-development-llm-server/README.md).
- Prefer a change that fails safe: verify the result, keep the old state restorable, and
  give the user a rollback command before running anything risky.
- Ask the user before any such change, even when the rest of the task is already approved.

## Key conventions

- Never run `kubectl` (or `helm` against a cluster) on the local machine: its kube context points at a work cluster, not at this one. To inspect this cluster, ask the user.
- Full VPN services architecture in [`provisioning/helm/vpn/AGENTS.md`](provisioning/helm/vpn/AGENTS.md), human documentation is [`XRAY_VPN.md`](XRAY_VPN.md)
- Worker nodes connect via Tailscale; Tailscale hostnames used throughout (not public IPs)
- The cluster is dual-stack (IPv4 primary, IPv6 secondary). k3s takes node IPs from `tailscale0` (`--flannel-iface`), so no node IP is hard-coded. Pod/Service CIDRs live in `provisioning/common/.env` and are fixed at cluster creation — changing them needs a full rebuild. See [`projects/2026-10-04-k3s-dual-stack-ipv6`](projects/2026-10-04-k3s-dual-stack-ipv6/README.md)
- All alerting and operational notifications go to Telegram
- When you show a pull request link to the user, link to its changes page, `https://github.com/<owner>/<repo>/pull/<number>/changes`, not to the main page of the pull request
- Never log a whole request body or other external JSON (webhooks, API payloads). Log only the fields that the code uses, by name: a payload can hold IDs, tokens and personal data that the logs (Datadog, Loki) must not keep

## SDLC

When writing or reviewing code, follow [`CODING_GUIDELINES.md`](CODING_GUIDELINES.md).

### Environment Setup

The main checkout of this repository (`/code/projects/<repo>`) stays on `main`, and several agents
use it at the same time. Never change anything in it: no edits, commits, branch switches or
stashes. Use it only to pull `main` and to add or remove worktrees.

Before any change to the code of the repository, in this order:

1. Pull the latest `main` in the main checkout: `git pull --ff-only origin main`.
2. Create a separate worktree for the task from that `main`:
   `git worktree add -b <branch> /code/worktrees/<repo>/<branch> main`.
3. Make all the changes, run the checks and commit in that worktree only.

Do every task in its own worktree, even a small one. Remove the worktree when its pull request is
merged or closed.

### Implementation (Coding)

When the code is ready and local checks passed, open the pull request and send its link to the user
in the chat. Then, without waiting for an answer, run the Code Review Loop, in a background sub-agent
if you can. When it is finished, tell the user to review the pull request; merging is their decision.

### Code Review

#### Codex code review

When you open a pull request, and when the user asks for a Codex review, comment `@codex review`.

#### Code Review Loop

**Code Review Loop** is the cycle: request a code review, wait for the result, read and analyze the
feedback, make the changes, and request a code review again. Repeat it until there are no more
reasonable comments, or until the review agents run out of quota or do not respond within 10 minutes.

Reply to every review comment, whether you accept it or reject it. For an accepted comment, say
what you changed. For a rejected one, say why.

### Merging

Never merge a pull request without the user's approval of that exact pull request.

Before merging, read all pull request comments and handle any open ones.

## Service Deployment

Charts live under `provisioning/helm/<chart>/` or grouped as
`provisioning/helm/<namespace>/<chart>/`; the leaf directory is the release name.
Releases in the same namespace deploy sequentially in path order. All charts share `provisioning/helm/global-values.yaml` merged at deploy time alongside the chart's own `values.yaml`. Its values all sit under `global` and are read as `.Values.global.<name>`, because Helm passes only `global` to subcharts.

CI is coordinated by `.github/workflows/deploy.yml`: check → discover affected
images/charts → build and publish images → sync provisioning once → Helm upgrade
and wait for readiness. New top-level `<service>/Dockerfile` files and Helm charts
are discovered automatically; optional service exceptions can be declared in
`.github/deploy-config.json`. Grouped charts derive their namespace from the folder.
See [the deployment guide](.github/README.md) when adding a service.

Services publish and deploy `:latest` with `imagePullPolicy: Always`. After Helm
creates/updates releases, CI restarts workloads using rebuilt images and waits
for rollout readiness. Chart-only updates do not trigger additional restarts.
Common values or upgrade-script changes select every chart.
Runs are serialized across builds and deployment; planning uses the last successful
push deployment to include changes from replaced pending runs.

### Verify services with monitoring MCP tools

When Datadog MCP or Grafana MCP tools are available, use their read-only metrics,
logs and deployment information to check this personal infrastructure. Scope queries
to the affected services and the relevant time window.

For any change requiring post-CI/CD or post-deployment verification, wait for the
relevant CI/CD or deployment to finish, then inspect the available signals for
deployment readiness, service health, restarts and errors in logs. Combine these findings with the relevant smoke tests below; a successful CI/CD
run alone does not establish service health. Report what was verified, any problems
found, and any checks that the available tools could not perform.

### Network speed between nodes (iperf3 monitor)

The iperf3 monitor measures throughput between node pairs; use it before adding a new speed
check. Config: `iperf3Monitor` in `provisioning/helm/telemetry/vm-stack/values.yaml`, code in
`files/iperf3-agent/` and `files/iperf3-scheduler/`, Grafana dashboard `iperf3.json`.

- An agent with an iperf3 server (port 5201) runs on each node of `sourceVpsList`. The
  scheduler on senaev-madrid runs the `tests` pairs one by one, 300 s apart; each test is
  `iperf3 -c <target> -t 10 -b 20M`, so the source sends to the target, capped at 20 Mbit/s.
  A test can set another cap with `bitrateMbps` (1–1000); FirstVDS ↔ Hetzner use 100.
- Targets are node names that resolve to Tailscale addresses (100.x), so the traffic is
  WireGuard over UDP on the tailnet, not a public TCP connection. It can differ from what a
  public TCP/TLS connection (for example the VPN) gets on the same path.
- Metrics in VictoriaMetrics, by `source` and `target`: `iperf3_received_bits_per_second`,
  `iperf3_sent_bits_per_second`, `iperf3_retransmits`, `iperf3_test_failures_total`,
  `iperf3_tests_total`. Agent logs `🔎 Target resolution` show the address that was tested.
- To measure a new direction, add a `source`/`target` pair to `tests`; both nodes must be
  in `sourceVpsList`.

### Smoke test after a deploy

Run `npm run test:smoke` from the repository root, always through npm. It checks that the
public websites answer, and needs no cluster access. The list of URLs is in
`scripts/smoke-test-websites.test.ts`.

For the Obsidian MCP connector, ask ChatGPT to read a note, search the vault and add a diary
record, then check the `📓 Obsidian MCP message` logs of cluster-helper.

For the code MCP connector, ask ChatGPT to list a folder under `/code`, then check the
`🧑‍💻 Code MCP message` logs of cluster-helper.

For the Grafana MCP connector, ask ChatGPT to list the Grafana dashboards and to query `up`
for the last hour, then check the `📈 Grafana MCP message` logs of cluster-helper.

For the Telegram MCP connector, ask Claude Code to send a short Markdown message to the
`owner` channel, then check that it arrived and the `✉️ Telegram MCP message` logs of cluster-helper.

## MCP endpoints

cluster-helper serves OAuth-protected MCP endpoints on `mcp.senaev.com` and uses the
authorization server on `auth.senaev.com` (`cluster-helper/src/oauth/`). The list of endpoints
and their wiring are in `cluster-helper/src/mcpEndpoints.ts`, tested by `mcpEndpoints.test.ts`:

| Path | Server |
|---|---|
| `/obsidian` | cluster-helper itself: the obsidian-* tools, forwarded to obsidian-sync |
| `/code-tools` | cluster-helper itself: the code-* tools, forwarded to code-tools |
| `/grafana` | proxied to `mcp-grafana` (`provisioning/helm/telemetry/vm-stack/templates/mcp-grafana.yaml`) |
| `/telegram` | cluster-helper itself: `telegram-send_message`, posted by the senaev.com bot |
| `/node-shell` | Request commands on cluster nodes with Telegram approval |

The Telegram MCP has one tool, `telegram-send_message(channel, text)`: `text` is Telegram Rich
Markdown (`sendRichMessage`, up to 32000 characters), sent unchanged. `channel` is a name from
the allowlist `cluster-helper/src/telegramMcp/telegramMcpChannels.ts` (`owner`, `cluster`,
`media-server`, `vpn-subscription`, `obsidian-tasks`, `tricky-dad`, `job-search-framework`), which maps each name to the
chat id that cluster-helper already has in its env. The client never sees a chat id: the tool
list shows only the names, and a Telegram error has the chat id replaced with the name. To add
a chat, add an entry there; the bot must be in the chat (an admin in a channel). A chat that only
receives posts also goes into `cluster-helper/src/ignoredChatsWhitelist.ts`, or each message in it
logs `Received Telegram message from unexpected chat`.
The tool description (`TELEGRAM_RICH_MARKDOWN_SYNTAX`) lists the syntax checked in Telegram:
`==highlight==`, `||spoiler||` and `>` quotes; a single newline is joined into the line before it.

Each endpoint is its own OAuth resource (RFC 8707): the token `aud` is the resource that the
client asked for, and a token for one endpoint is rejected by the others. All of them share the
same login and authorization server. `/obsidian` is the default resource for a client that sends
none. The only login is Google: a verified Gmail address listed in Vault `GOOGLE_OAUTH_ADMIN_EMAILS`.
The username and password login was removed on 2026-11-17; that changed the token signing key
(now derived from `AUTH_TOKEN_SIGNING_SECRET` alone), so every earlier token stopped working and
each client (ChatGPT connectors, Claude Code, OpenCode) must log in again with Google. Google
blocks its sign-in in embedded webviews (`disallowed_useragent`): open the login link in the
system browser. ChatGPT needs one connector for each endpoint. The combined `/chat-gpt` endpoint was
replaced by `/obsidian` and `/code-tools` on 2026-11-16.

There is no client registration: the allowed clients are hard-coded in
`authorizationServer.ts` by their Client ID Metadata Document URL — ChatGPT, OpenCode
(`https://opencode.ai/oauth/opencode/client.json`, loopback redirect on any port) and Claude Code
(`https://claude.ai/oauth/claude-code-client-metadata`, `http://localhost:<port>/callback` or
`127.0.0.1`; Claude Code sends this client id only with that loopback redirect). One more client
is static: OpenCode of the senaev workspace uses its public callback, and OpenCode sends its CIMD
client id only when no `redirect_uri` is configured, so each cluster-helper server in `opencode.mcp`
sets `oauth.client_id: opencode.senaev.com`, allowed only with
`https://opencode.senaev.com/auth/mcp/callback`.

`mcp-grafana` runs in the telemetry namespace as part of the vm-stack release, alongside Grafana. cluster-helper calls `http://mcp-grafana.telemetry.svc.cluster.local:8000/mcp`; its cross-namespace NetworkPolicy requires both namespace senaev-com and pod label app=cluster-helper. `mcp-grafana` has Editor rights in Grafana. Its init container logs in with the Grafana admin
and creates the `mcp-grafana` service account and a new token on every pod start, so there is
no manual step on a new cluster. The `watch-service-account-token` sidecar checks the token every
minute and makes a new one if Grafana rejects it (for example after Grafana lost its database);
`mcp-grafana` reads the token file on every call, so it needs no restart. Only cluster-helper can reach its MCP port through the NetworkPolicy; no public ingress or shared internal bearer token is configured. OAuth is checked by cluster-helper, which strips client credentials before proxying. See
[`projects/2026-10-18-15-00-grafana-mcp-for-chatgpt`](projects/2026-10-18-15-00-grafana-mcp-for-chatgpt/README.md).

## Alerting heartbeat

vmagent, VMSingle, vmalert and Alertmanager all run on senaev-madrid, so when that node or the
stack is down no alert can fire. A dead man's switch covers this: the always-firing
`alerting-heartbeat` rule (`provisioning/helm/senaev-com/templates/alerts.yaml`) is true only
while node-exporter samples are fresh, and Alertmanager sends it every minute to
`POST /alertmanager/heartbeat` on the internal port of cluster-helper, which runs on hetzner.
When no heartbeat arrives for 5 minutes, cluster-helper posts `🚨 Alerting is down` to the
cluster Telegram chat once, and `✅ Alerting recovered` when heartbeats return
(`cluster-helper/src/alerts/alertingHeartbeatMonitor.ts`). After a cluster-helper restart it
waits 5 minutes before judging. It does not cover an outage of hetzner itself.

## Telegram public API

`POST https://api.senaev.com/telegram-public-bot-api/<method>` with a JSON body is a thin proxy
to the Bot API of the senaev.com bot, for scripts outside the cluster and the tailnet: the body
goes to `https://api.telegram.org/bot<token>/<method>`, only the token is added, and the answer
comes back unchanged. JSON only, up to 1 MiB. All methods and chats are allowed. Clients send
`Authorization: Bearer <secret>`, Vault `TELEGRAM_PUBLIC_API_SECRET`, checked before the body
is read. Code: `cluster-helper/src/telegramPublicApi.ts`. See
[`projects/2026-11-12-14-15-public-telegram-notification-path`](projects/2026-11-12-14-15-public-telegram-notification-path/README.md).

## Internal mTLS between the Node.js services

Our Node.js services call each other with mTLS, not tokens. A service accepts a request only with a
valid client certificate of our private CA, and only from the services it allows. Fail closed: never
fall back to plain HTTP or a token.

## Node shell

Connect to `https://mcp.senaev.com/node-shell` with Google sign-in. Call `node-shell-submit`
once per request with the target node, the exact command, and a brief
explanation of its purpose, action, and expected outcome. The owner has ten minutes to approve
or reject the request in Telegram. Use the returned `requestId` with `node-shell-status` and
check `request.status.type` until it is `completed`. Read the completion reason and any exit
code or output under `request.status`. Call `node-shell-stop` with the same `requestId` to stop
a running command without another approval.

## Shared Toolchain

The root `package.json` is not a workspace root. It is a private manifest that owns the
shared toolchain — eslint, vitest, typescript, `@types/node`, lefthook — while every package
keeps its own dependencies and its own lockfile. Packages are still built and deployed one
by one, and Docker build contexts stay per-package.

Run all checks from the repository root; the packages have no check scripts of their own:

```
npm run simple-checks   # all checks below at once, concurrently -- what the pre-push hook runs
npm run lint            # eslint, one root eslint.config.mjs for all packages
npm run typecheck       # tsc --noEmit per package, in sequence
npm test                # fast unit suite (100 ms per-case target, not a hard timeout)
npm run test:integration # real filesystem/process/worker and dependency integration coverage
npm run test:all         # both suites; this is the CI/pre-push test gate
npm run check:python    # syntax of every *.py file (ast.parse, writes no __pycache__)
npm run check:shell     # syntax of every *.sh file (sh -n for #!/bin/sh scripts, else bash -n)
npm run check:helm      # helm lint of every chart, with global-values.yaml + its values.yaml
```

The three `check:*` scripts are in `scripts/check-syntax.sh`. They find files with `git ls-files`,
so a new file is checked without a config change, also before it is first committed. They need
`python3`, `bash` and `helm` on the `PATH`; the GitHub `ubuntu-latest` runner has all three.

`simple-checks` runs the other scripts with `concurrently`, so it takes about as long as the
slowest one instead of their sum. Output is streamed live behind a coloured `[lint]`,
`[typecheck]`, `[test]` or `[check:*]` prefix, and a timings table is printed at the end. Every
check runs to completion even when another fails, so one push reports every problem at once;
the exit code is non-zero if any of them failed.

The concurrent check limits Vitest to half the available CPUs so native worker and
child-process tests can make progress alongside lint and typecheck. Standalone
`npm test` and `npm run test:all` continue to use all available CPUs when run alone.

Because there is no workspace hoisting, typed linting, `tsc` and the tests each need the
package's own `node_modules`. A fresh clone therefore needs `npm ci` at the root **and** in
every package. `npm run ci:all` (`scripts/ci-all.sh`) does both, for every folder with a
committed `package-lock.json`; `.github/workflows/check.yml` runs it too.

Config lives at the root: `eslint.config.mjs` (React rules scoped to nextjs-app and senaev-utils),
`tsconfig.base.json` and `vitest.config.mts`.

`vitest.config.mts` reuses thread workers only for an explicit allowlist of pure
`senaev-utils` tests in the `senaev-utils-pure` project. Keep tests with module mocks,
environment mutations, DOM, filesystem or process behavior in the isolated project.
Review isolation requirements before adding tests to an allowlisted directory.
Use `npm run test:all -- --project='senaev-utils*'` to run all library projects.

Test files end in `.test.ts`. Use `.integration.test.ts` for the integration suite.
Keep real filesystem security, atomicity, process signals and worker cancellation in
the integration suite. Higher-level code/vault file tests use the synchronous diff
core as a double for native workers, keeping actual diff output and cooperative
cancellation checkpoints; the library integration suite still tests real workers.
Do not mock the behavior being asserted. CI and pre-push always run `test:all`.

### Test design and runtime

Every new or modified unit test must be designed to pass in **less than 100 ms**,
including its per-test setup and cleanup. Investigate cases above that budget with
standalone Vitest duration reports before considering the work complete.

- Mock external services, network calls, subprocesses, workers and other expensive
  collaborators when their real implementation is not the behavior being asserted.
- Use fake timers for delays, retries, timeouts and polling. Advance the clock to
  explicit boundaries; use controlled promises for synchronization instead of sleeps.
- Use the smallest representative fixtures that cover the relevant boundaries.
  Reuse immutable expensive fixtures, but keep mutable test state independent.
- A test that checks file permissions must not expect a fixed mode: the umask of the
  runner trims the mode given at creation (the Claude Code and OMP containers use
  `umask 077`). Compare with the file's own mode before the action, or set the mode with
  `chmod`, which ignores the umask.
- Never mock the function or behavior under test, remove assertions, skip coverage,
  or increase timeouts merely to meet the budget.
- When real cryptography, filesystem safety, process behavior or large stress inputs
  are essential and cannot fit the budget, keep that coverage in an explicitly
  documented integration test and retain fast unit coverage of the surrounding logic.
  Moving a test is not a runtime optimization: report integration durations too.

The 100 ms budget is a test-design requirement, not a brittle wall-clock timeout:
shared CI load can affect measurements. Measure slow cases in isolation to distinguish
unnecessary work from scheduling contention, then fix the cause.

Every package extends `tsconfig.base.json`, so the library is held to the same strictness as
the services — including `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.
senaev-utils overrides only `module`, `moduleResolution`, `esModuleInterop` and `lib`,
because browser bundlers compile it too.

`.github/workflows/check.yml` gates the coordinated deployment workflow and npm
publishing. Deploy checks every push and pull request; PRs build affected images
without publishing or accessing the cluster.

### Git hooks

`core.hooksPath` on this machine points at Datadog's managed global hooks, so plain
`lefthook install` fails with a permission error. The global `pre-push` scans for secrets and
then chains into the repo-level hook, so both can coexist — install lefthook into
`.git/hooks` without taking the global path over:

```
git config --local core.hooksPath .git/hooks
npx lefthook install
git config --local --unset core.hooksPath
```

Never leave `core.hooksPath` overridden: that silently disables the managed secret scanner
for this repository.

## Shared Package: senaev-utils

`senaev-utils/` holds the shared TypeScript library, moved here from its own repo with its full history. It ships raw source (`files: ["src"]`, no build step), so consumers import the TypeScript directly.

The services in this repo consume it **by path**: `"senaev-utils": "file:../senaev-utils"`, which npm links as a symlink into `node_modules`. A change to `senaev-utils/` is therefore picked up immediately, with no version bump and no publish step in between.

It is **also published to npm**, because `supabase-list-notes` lives in a separate repo and pins an exact published version. `.github/workflows/publish-senaev-utils.yml` lints, tests and typechecks it, then publishes `1.0.0-ci.<run_id>.<attempt>` under the `ci` dist-tag on every push to `main` that touches `senaev-utils/**`. That external consumer is why publishing stays on npm, and why the package must keep `@types/node` in `dependencies` and must not raise `engines.node` past `>=18`. For the same reason the mTLS client uses undici 6.x (`undici` 7 needs Node 20.18).

Services linking the library use the repository root as their Docker context.
The planner rebuilds packages declaring a `senaev-utils` dependency when the
library changes. The root `.dockerignore` keeps that context small; services
must not carry their own. Context exceptions are declared in the deployment config.

Publishing uses npm **trusted publishing** (OIDC, no token). The trusted publisher on npmjs.com is bound to both the repository and the workflow filename, so renaming either breaks publishing until it is updated.

## Secrets Management

Secrets are managed using HashiCorp Vault and the External Secrets Operator.

1.  **Vault:** Secrets are stored in Vault under the `senaev-com-kv` path.
2.  **External Secrets Operator:** The External Secrets Operator is configured to read secrets from Vault and create corresponding Kubernetes secrets.
3.  **Kubernetes Secrets:** The applications running in the cluster can then mount these Kubernetes secrets as environment variables or files.

## Supabase Integration

Supabase is used as a managed Postgres backend.

Credentials (`SUPABASE_PROJECT_URL`, `SUPABASE_PUBLISHABLE_KEY`) are stored in Vault and injected as env vars via the `senaev-com-kv-secrets` Kubernetes secret.


## LLM workspaces

Coding agents that run in the cluster and work on a shared `/code` folder. Values:
`llmWorkspaces` in `provisioning/helm/senaev-com/values.yaml` (schema in `values.schema.json`);
templates: `provisioning/helm/senaev-com/templates/llm-workspace/`.

| Workspace | Node | Components |
|---|---|---|
| `senaev` | senaev-madrid | OpenCode, OMP (`omp.senaev.com`), Code Tools, Claude Code, Codex |
| `galkin` | senaev-madrid | OMP (`omp.galkin.senaev.com`) |

Both use the Traefik of hetzner (`traefik-hetzner`).

### Structure

- An entry turns on the components it needs. It sets `enabled` and inherits nothing from other
  entries. Its name prefixes every resource. OpenCode needs `git` and `telegram`; Code Tools needs
  OpenCode; Claude Code and Codex need `git`.
- The pods of a workspace run on its `vps` node and keep their data in node folders under
  `<clusterRootPath>/volumes/` (`hostPath`; no PVCs). `enabled: false` removes the resources but
  keeps the folders. To move a workspace to another node, copy the folders; see
  [`projects/2026-11-14-21-40-llm-workspace-madrid`](projects/2026-11-14-21-40-llm-workspace-madrid/README.md).
- All components share `/code` (`volumes/<name>-code`). Each one keeps its own login and state
  in its own folder. Never delete a login folder. The Telegram helper of Claude Code also mounts
  the Codex login folder, to log Codex in.
- `/code` holds `projects/<repo>` and `worktrees/<repo>/<branch>`. This layout is described in the
  workspace instructions, the `<name>-instructions` ConfigMap mounted as `/AGENTS.md`. Agents
  editing the same tree do not lock each other out.
- Do not rename `senaev`: its folders would move, and cluster-helper calls `senaev-code-tools`.
- No resource limits; memory requests only. CLI versions are pinned in the Dockerfiles; raise
  them in a pull request.

### Security

The agents run commands without approval, so the container is the sandbox, and an agent can read
everything in its container.

- Every coding pod and container includes the helpers of `_access.tpl`. `podAccess`: seccomp
  `RuntimeDefault`, no service-account token. `containerAccess`: no privilege escalation, all
  capabilities dropped. `egress`: DNS, the workspace Traefik on 443 and the public internet only;
  no private, tailnet or link-local ranges. Ingress is allowed only from each component's own
  caller. A new component includes all three helpers.
- Keep credentials out of the agent container. The SSH key is only in the `ssh-agent` sidecar
  (`_ssh-agent.tpl`), and the agent gets `SSH_AUTH_SOCK`. Each component reads its own secret,
  not `senaev-com-kv-secrets`. Open work:
  [`isolate-secrets-from-llm-workspaces`](projects/2026-11-15-21-54-isolate-secrets-from-llm-workspaces/README.md),
  [`isolate-mcp-credentials`](projects/2026-11-16-20-55-isolate-mcp-credentials/README.md).

### Components

- **Code Tools** (`code-tools/`): the MCP server with the code-* tools. Only cluster-helper calls
  it (mTLS on 8443; `/health` on 8081). One replica, because operation IDs are kept in memory.
- **OpenCode** (`_opencode.tpl`): a web UI at `https://opencode.senaev.com` (Vault
  `OPENCODE_PASSWORD`) and a Telegram bot, in one Deployment. MCP servers: `opencode.mcp`.
- **OMP** (`_omp-web.tpl`): a web UI. Keys come from its own `<name>-omp-web-env` secret. No MCP
  servers.
- **Claude Code** and **Codex**: below.

### Claude Code

- `claude remote-control` runs in `/code`, so the Claude app (tab Code) and claude.ai/code drive
  it. The model and the auto-compact level come from `claudeCode.*`. HOME is
  `volumes/claude-code`: the login and the sessions.
- The login is the claude.ai subscription. Remote Control does not accept a token, so the login
  is not in Vault. It expires after about 30 days.
- The `telegram-login` container (`claude-code/telegram-login/`, bot
  @senaev_claude_helper_bot, only the owner's chat) handles the logins:
  - `/claude_auth` logs Claude Code in, and the bot warns before the login expires;
  - `/claude_mcp` logs in to the MCP servers;
  - `/codex_auth` logs Codex in, and `/codex_pair` pairs it with the ChatGPT app.

  This container holds the bot token, so it is separate from the agent container. By hand:
  `kubectl -n senaev-com exec -it deploy/senaev-claude-code -c claude-code -- claude auth login`.
- MCP servers: `claudeCode.mcp`, written into `~/.claude.json` on each start, which removes
  servers added by hand. They use OAuth with a localhost callback: the bot forwards the callback
  address the user sends back.
- Details: [`projects/2026-11-15-18-42-claude-code-remote-control`](projects/2026-11-15-18-42-claude-code-remote-control/README.md).

### Codex

- Remote control runs in the Codex app-server daemon. `start.sh` restarts the daemon when it is
  gone. The ChatGPT account needs MFA for pairing.
- The login is the ChatGPT subscription. HOME is `volumes/codex`: the login, the pairing and the
  sessions. By hand: `kubectl -n senaev-com exec -it deploy/senaev-codex -c codex -- codex login --device-auth`.
- `start.sh` rewrites `~/.codex/config.toml` on each start, which replaces edits made by hand:
  - no approvals and no sandbox;
  - `model_auto_compact_token_limit` and `model_reasoning_effort` from `codex.*`.
- No MCP servers in `config.toml`. Codex uses the ChatGPT connectors of the account (Obsidian,
  Code Tools, Grafana, Datadog, Gmail).
- Details: [`projects/2026-11-19-21-17-codex-remote-control`](projects/2026-11-19-21-17-codex-remote-control/README.md).

### Prompt API and the job search round

- Claude Code and Codex each serve a prompt API, `POST http://<name>-<component>:8080/run` with
  `{ "prompt": "..." }` (`claude-code/prompt-api/`, `codex/prompt-api/`).
  - It runs the CLI without approvals in `/prompt-api`. When the run ends, it answers with
    `{ status, result, isError, durationMs, numTurns }`; Claude also adds `costUsd`.
  - 502 when the run fails, 409 while another run is going on, 60 minutes at most.
  - Only n8n can reach it. It starts before the login check, so the readiness probe does not wait
    for a login.
- The n8n `job-search-round` workflow runs Monday to Friday at 04:00 UTC:
  1. It sends Claude Code a prompt to follow the Obsidian note `LLM Job Search Playbook`.
  2. If Claude Code fails with the subscription limit, it sends the same prompt to Codex, which
     gets its own 60 minutes.
  3. It sends the answer to cluster-helper `/job-search/round-report`, which posts it to the Job
     Search Framework chat and adds it to the note `LLM Recommendations Log`.

  Errors go to the cluster chat. There is no retry, so the report is never posted twice.

## Datadog APM whitelist

The Datadog node agent runs only on the nodes in the `agents` node affinity of
`provisioning/helm/datadog/values.yaml`. APM injection uses the same node list as a whitelist
in `apm.instrumentation.targets`. The admission webhook runs before scheduling and selects
pods only by labels, so a pod with `admission.datadoghq.com/enabled: "true"` must also have a
`vps` label equal to its `nodeSelector.vps`. To enable APM on a node, add it to both lists.
