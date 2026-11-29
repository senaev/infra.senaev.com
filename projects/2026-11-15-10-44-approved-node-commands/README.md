# 2026-11-15 — Telegram-approved node commands

- [ ] Allow LLM workspaces to request commands on Kubernetes nodes with explicit user approval.

## Goal

One request, one command, one result. Cluster helper asks the user in Telegram with
Approve / Reject buttons before running a command on the chosen node.

## Context

- Decision (2026-11-20): one executor on the control plane reaches every node. No DaemonSet
  and no per-node executor. Every approved command runs as root anyway, so a privileged pod
  on every node adds no safety; it only adds a host-root entry point per node.
- The executor is a small pod pinned to hetzner, separate from cluster-helper, which faces
  Telegram. It is `privileged: true` with `hostPID: true`, and enters the hetzner host with
  `nsenter -t 1 -a`. From there it acts as hetzner's root:
  - on hetzner itself, it runs the command directly in the host;
  - on any other node, it runs `ssh root@<node> -- <command>` from the host, over the
    tailnet by Tailscale hostname, with the SSH key of hetzner's root, which every node
    already accepts (confirmed by the user, 2026-11-20).
  - The configured local host is always eligible. The executor discovers other eligible
    hosts from Kubernetes node `vps` labels on each request (2026-11-27).
- No SSH key in Kubernetes: not in Vault, a Secret or an `ssh-agent` sidecar. The key
  stays on hetzner's disk, and no node needs a change. SSH starts in the host network
  namespace, where the tailnet already works, so the pod keeps `hostNetwork: false`
  and its API stays in the pod network.
- The executor is root on the control plane, which holds the k3s cluster keys and every
  Secret, and through the key root on every node. Treat it as the most privileged
  workload: one container, no other process in the pod, a minimal image, and only the
  authenticated API as input.
- SSH uses the host's own `known_hosts`, with `BatchMode=yes` and
  `StrictHostKeyChecking=yes`: no prompt, and a changed host key fails the command.
- Timeouts end the command on the node, not only the SSH session: closing a session does
  not kill what it started. The executor wraps each command in a transient systemd unit,
  `systemd-run --wait --pipe --collect -p RuntimeMaxSec=<timeout> -- /bin/sh -c <shell-quoted command>`.
  systemd stops the unit's whole cgroup at the limit (SIGTERM, then SIGKILL after the stop
  timeout), including children that left the process group. Every node runs systemd (k3s).
  `DELETE /executions/:id` creates a stop marker on the host and runs `systemctl stop` on the unit by its name, derived from the execution ID; a unit that starts after the marker exits without running the command.
- Restrict executor API ingress with NetworkPolicy to cluster-helper's pod and the API port.
  No public Ingress or host port. NetworkPolicy is not authentication.
- Decision (2026-11-22): cluster-helper → executor is mTLS, with the internal CA that is now
  in `main` (see "Internal mTLS" in [AGENTS.md](../../AGENTS.md)). node-shell allows only
  `cluster-helper.senaev-com.svc.cluster.local`; it has no plain port.
- LLM workspaces must not hold executor credentials or direct access to the executor.
  No other workload on hetzner may be privileged or mount host paths, so none can read the key.
- Approve the exact command string and selected node. Inspecting or pinning scripts
  and transitive commands is outside scope. No interactive shell sessions.

## Request fields

Every submission includes the `host`, the exact `command`, and three explanations shown
in Telegram.

| Field | Description for the calling agent | Example |
|---|---|---|
| `context` | Overall project purpose. Aim for one sentence of at most 128 characters. | Diagnose intermittent VPN transfer stalls. |
| `actionDescription` | Concisely explain what this particular command does. | Read current TCP socket statistics on the home node. |
| `expectedOutcome` | Concisely describe the result expected from this command. | Socket counters showing retransmissions and connection states. |

Telegram shows the full approval text and highlights the host in the bold title. After completion,
the same message shows the outcome and the last 256 characters of stdout when available.
Approval applies to the exact displayed command, host, and explanations.

## Asynchronous API

The owner has ten minutes from request creation to approve the command. An approved
command can run for up to one hour.

- `submit` returns a `requestId` while it sends the Telegram approval message.
- `status(requestId, waitSeconds?)` returns a request whose `status.type` is `not_found`,
  `pending_approval`, `execution`, or `completed`. Approval moves the request to `execution`.
  With `waitSeconds` (at most 25 seconds), the call waits for a status change or the time limit.
- `stop(requestId)` stops a running execution without another approval. The outcome is
  `stopped`, `not_running`, or `not_found`. Use `status` for the final execution result.
- A `completed` status includes `completionReason` and `finishedAt`. A command that exits on its
  own gives `succeeded` with exit code zero and `failed` with a nonzero exit code. An executor failure
  gives `failed`. An explicit stop gives `stopped`. Rejection and expiration give `user_rejected`
  and `approval_expired`, respectively.
  Read `status.exitCode`, `status.stdout`, `status.stderr`, `status.signal`, and `status.outputTruncated`
  when present. Executor and approval delivery failures include a diagnostic `status.error`.
- Submit once, then poll `status` with `waitSeconds` until `status.type` is `completed`.
  Completed results are available for up to one hour.

## Plan

- [x] Deploy the mTLS executor and route approved commands to the selected node.
  [#284](https://github.com/senaev/infra.senaev.com/pull/284/changes)
- [x] Deploy Telegram approval and the asynchronous submit, status, and stop tools.
  [#359](https://github.com/senaev/infra.senaev.com/pull/359/changes)
- [x] Register Node Shell in the `senaev` Claude Code workspace and connect it to the ChatGPT
  account used by Codex. [#361](https://github.com/senaev/infra.senaev.com/pull/361/changes)
- [x] Ship highlighted hosts in Telegram, completion previews, and the fixed execution limit.
  [#362](https://github.com/senaev/infra.senaev.com/pull/362/changes)
- [ ] Verify sign-in through `/claude_mcp` and an approved command from a Claude Code session.
- [ ] Add the workspace skill planned for this rollout. The usage guide is available in
  [AGENTS.md](../../AGENTS.md#node-shell).

## Verification

- [x] Verify approved commands from Codex on all six cluster nodes, a rejected request with
  no execution, and intentional failures with exit code, stdout, and stderr on `hetzner`
  and `firstvds`.
- [x] Exercise a command with more than 256 characters of stdout on the deployed service.
  The command succeeded and the logs recorded no Telegram edit error.
- [x] Cover stop, late approvals, status waits, and result retention in the automated
  [request tests](../../cluster-helper/src/nodeShell/nodeCommandRequests.test.ts) and verify
  the executor's mTLS and stop behavior in the
  [integration tests](../../node-shell/src/nodeShellServer.integration.test.ts).
- [ ] Verify a live stop by request ID and confirm the stdout preview in Telegram.
- [ ] Check that long approval messages still show the outcome when the edit approaches
  Telegram's [rich-message limit](https://core.telegram.org/bots/api#rich-message-limits).
- [ ] Finish live checks for late approval, restart behavior, child process cleanup at
  the execution limit, and status lookup across authenticated clients.

## Result

Node Shell is deployed at `https://mcp.senaev.com/node-shell` and working through the
ChatGPT account connector in Codex. The latest deployment and smoke checks passed on
2026-11-29. [Deployment](https://github.com/senaev/infra.senaev.com/actions/runs/46245730070)

All six cluster nodes use UTC and were Ready after approved timezone changes
on `firstvds`, `proxmox-madrid`, and `senaev-madrid`. Claude Code sign-in and verification,
the workspace skill, and the remaining live checks above are open. The release and live
test details are in the [worklog](project-worklog.md).

## Confirmed execution decisions

- Run approved commands as root on all Kubernetes nodes without exceptions.
- Asynchronous API: `submit` returns `requestId` at once; agents poll `status` (2026-11-20).
- The `requestId` is the execution ID of node-shell. A request never runs again, and it is
  fine that the ID exists before the approval (2026-11-28).
- One privileged executor on hetzner (`hostPID: true`, `nsenter` into the host) reaches the
  other nodes over SSH with the existing key of hetzner's root; no DaemonSet (2026-11-20).
- Set the approval deadline to ten minutes after request creation and the execution limit
  to one hour from the start of the command.
- Fail immediately when the selected node is unreachable; no offline queue
  or automatic execution when the node returns. Connection failure detection is bounded by the TCP connect timeout and the command's deadline.
- Use existing cluster logging and its retention for operational/audit history.
  Do not build a separate history database, history UI or long-term output archive.
- node-shell keeps no state across restarts (2026-11-28): after a restart it forgets every
  execution, and a command that still runs goes on by itself on its host. Neither side has
  logic for repeated requests: the user approves a command once, and that approval is what
  keeps it from running twice.
- cluster-helper keeps its requests in memory too (2026-11-28): a restart forgets the pending
  approvals and the results. A button pressed after that answers that the request is no longer
  known, so an expired or forgotten request can never run.
- Telegram has one message per request, with the explanations, the command and the Approve /
  Reject buttons; the button press is the only input from Telegram (2026-11-28). The message is
  rewritten with the outcome.
- The MCP tools are on their own endpoint, `/node-shell` on `mcp.senaev.com`, with the same
  Google login as the others. The request ID can be shared between authenticated clients.
- Log structured request IDs, node, approval decision, execution status and exit code
  under existing logging conventions. Do not log full request bodies or indiscriminately
  copy commands/output that may contain secrets into logs.
