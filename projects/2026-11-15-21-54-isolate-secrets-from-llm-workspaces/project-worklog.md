# Worklog

## 2026-12-18 21:36 — OPENCODE_PASSWORD findings; opencode-data checked; Workflows kept off

- `OPENCODE_PASSWORD` (checked in the pinned OpenCode v2.2.3 binary, by reading its code; the
  sandbox did not allow starting a server without a password): in `serve` mode the password is
  `OPENCODE_PASSWORD || random`, and auth is on whenever it is not empty, so OpenCode cannot run
  without one. Auth accepts Basic `opencode:<password>`, `?auth_token=` or a signed cookie.
  OpenCode strips the variable from the env of the commands it runs, but the agent can read it
  from the process. Traefik `basicAuth` (`removeHeader: true`) and OpenCode share the
  `Authorization` header, so the plan is Traefik Basic auth plus nginx in the pod that sets
  OpenCode's header; the plan is in the README. The user asked not to build it yet.
- Shared `opencode-data` folder: only the bot mounts the subPath `telegram-bot`; no other pod
  mounts it or its parent. Done.
- The user asked whether the GitHub App may get Workflows. Kept off: a branch workflow could
  publish `senaev-utils` to npm (trusted publishing bound to repo and file name only) and push
  `:latest` images. Preconditions are in the README.
- The user deletes the old `mitm-proxy` package later with other deprecated packages; out of
  scope.

## 2026-12-16 21:30 — old credentials revoked

The user said in chat that they revoked all old tokens and secrets: the SSH key on GitHub and
`TELEGRAM_OPENCODE_SSH_PRIVATE_KEY` in Vault, and the token in the Codex session log of
2026-11-22. `GH_TOKEN` was revoked earlier, on 2026-12-10. Left in the project:
`OPENCODE_PASSWORD`, the shared `opencode-data` folder and deleting the old `mitm-proxy` package.

## 2026-12-16 20:58 — API keys through the sidecar verified (PR #485 deployed)

PR #485 (`e57724ea`) was merged by the user's Approve with auto-merge, and its Deploy run
succeeded. The agent pods restarted at about 18:03 and stay `Running` with 0 restarts. In the
`claude-code` container, `git fetch` and a dry-run push to a new branch worked, so the
`github.com` rule, now in the code, adds the app credentials. The sidecars started with:

```
senaev-opencode-telegram  "hosts":"github.com,api.github.com,uploads.github.com,api.groq.com,openrouter.ai"
senaev-omp-web            "hosts":"github.com,api.github.com,uploads.github.com,api.groq.com,openrouter.ai"
galkin-omp-web            "hosts":"api.groq.com,openrouter.ai"
```

The user then sent voice messages in OMP and to the OpenCode Telegram bot. The `llm-secrets`
logs (node-shell, approved by the user):

```
== senaev-opencode-telegram llm-secrets
{"event":"request","host":"api.groq.com","method":"POST","path":"/openai/v1/audio/transcriptions","status":200,"ms":555}
{"event":"request","host":"api.groq.com","method":"POST","path":"/openai/v1/audio/transcriptions","status":200,"ms":606}
{"event":"request","host":"openrouter.ai","method":"POST","path":"/api/v1/chat/completions","status":200,"ms":1137}
...
== senaev-omp-web llm-secrets
{"event":"request","host":"openrouter.ai","method":"GET","path":"/api/v1/models","status":200,"ms":1040}
...
{"event":"request","host":"api.groq.com","method":"POST","path":"/openai/v1/audio/transcriptions","status":200,"ms":558}
{"event":"request","host":"openrouter.ai","method":"POST","path":"/api/v1/responses","status":200,"ms":1194}
== bot
[Voice] Transcribed audio: 7 chars
[Voice] Transcribed audio: 40 chars
```

Speech-to-text and the LLM calls of OpenCode and OMP go through `/forward/` with the keys that
only the sidecar holds; the apps send placeholders. Later the user checked galkin's OMP (no
`git`, sidecar with only `api.groq.com` and `openrouter.ai`) and reported that it worked; its
logs were not read.

## 2026-12-16 17:38 UTC — auto-merge; shared helpers of the agent templates

The user turned on auto-merge and branch deletion in the repository and changed the ruleset of
`main`. Read back through the API:

```
{"allow_auto_merge":true,"delete_branch_on_merge":true}
{"checks":{"contexts":["check / Lint, Typecheck, Test, Syntax","plan"],"strict_required_status_checks_policy":false},
 "pr":{"dismiss_stale_reviews_on_push":true,"require_last_push_approval":false,"required_approving_review_count":1,"required_review_thread_resolution":true}}
```

"Approval of the most recent push" stays off: the user is the only approver and could not approve
a pull request they pushed to last; dismissing stale approvals covers pushes after the approval.
`AGENTS.md` (Merging) now says: turn on auto-merge after the review loop, and the user's Approve
merges.

In PR #485 the repeated pod blocks of the agent templates moved into helpers in `_workspace.tpl`
(`reloadAnnotations`, `gitEnv`, `agentVolumeMounts`, `agentVolumes`). The render, compared
object by object with lists sorted, differs only in `readOnly: true` on the `/AGENTS.md` and
`/CLAUDE.md` mounts of Code Tools and OpenCode.

Then, at the user's request, the rules moved into the code of the sidecar (`rules.ts`):
`MITM_RULES` and `llmSecrets.rules` are gone. The GitHub rules come from the GitHub App in the
code, and the chart passes only `LLM_SECRETS_API_KEYS` (host → key name), so every header format
is in tested code. The render differs only in that env:

```
<             - name: MITM_RULES
>             - name: LLM_SECRETS_API_KEYS
>               value: "{\"api.groq.com\":\"GROQ_API_KEY\",\"openrouter.ai\":\"OPENROUTER_API_KEY\"}"   (OpenCode, OMP ×2)
>               value: "{}"   (Claude Code, Codex, Code Tools)
```

## 2026-12-14 UTC — git over HTTPS works; `ssh-agent` sidecar removed

PR #461 (`a4ae469d`) was deployed on 2026-12-12. The Deploy run failed only on Jellyfin and
`intel-gpu-plugin` (PR #442, fixed separately); the agent pods were recreated, because their pod
spec changed. In the new `claude-code` container:

```
$ cat /etc/gitconfig | head -3
[url "https://github.com/"]
  insteadOf = git@github.com:
  insteadOf = ssh://git@github.com/
$ git ls-remote --get-url origin
https://github.com/senaev/infra.senaev.com.git
$ git fetch origin main
From https://github.com/senaev/infra.senaev.com
 * branch              main       -> FETCH_HEAD
$ git push --dry-run origin a4ae469d…:refs/heads/dry-run-https-check
To https://github.com/senaev/infra.senaev.com.git
 * [new branch]        a4ae469d… -> dry-run-https-check
```

A push needs authentication even to a public repository, so the dry run shows that the proxy adds
the app token. Before the merge the user chose to delete `obsidian-vault` and
`obsidian-senaev-utils` from `/code` (with their unpushed branches) instead of installing the app
on them. This PR removes `_ssh-agent.tpl`, its includes and `git.sshPrivateKeyVaultKey`.

## 2026-12-12 09:41 UTC — `request-codex-review` works

The first tries on PR #456 and #455 got 502: GitHub refused the comment with 403. The token had
Issues: write only; a comment on a pull request also needed Pull requests: write, which the user
added to the same token. Then, in `claude-code`:

```
$ request-codex-review senaev/infra.senaev.com 456
Requested a Codex review of senaev/infra.senaev.com#456 at 7e321412.
$ request-codex-review senaev/infra.senaev.com 456
curl: (22) The requested URL returned error: 409
A Codex review of senaev/infra.senaev.com#456 at 7e321412 was already requested. Push a new commit to request another.
$ request-codex-review octocat/hello-world 1
curl: (22) The requested URL returned error: 403
Codex reviews can be requested only in senaev/infra.senaev.com.
$ gh api repos/senaev/infra.senaev.com/issues/456/comments --jq '...'
senaev 2026-12-12T09:41:15Z @codex review
```

The comment is the user's; the mitm-proxy log of the failed tries (status only, no token):

```
{"event":"codex-review","repository":"senaev/infra.senaev.com","pullRequest":"456","commit":"7e32141263229d7ede02904452474f3b3abc8a8f","status":403}
{"event":"codex-review-error","repository":"senaev/infra.senaev.com","pullRequest":"456","error":"Posting the comment failed with status 403"}
```

## 2026-12-11 UTC — `request-codex-review` deployed

CodeRabbit was removed (PR #452). PR #453 (with #454) added `request-codex-review` and the
mitm-proxy route that posts `@codex review` with `GITHUB_ADMIN_COMMENT_TOKEN`; it was merged as
`e2d7aede` and the Deploy run 48841441253 passed (build mitm-proxy, sync-provisioning, deploy
senaev-com). In the restarted `claude-code` container the command is there and the env has no
GitHub token:

```
$ ls -l /usr/local/bin/request-codex-review
-r-xr-xr-x 1 root root 246 Dec 11 17:59 /usr/local/bin/request-codex-review
$ env | grep -cE 'GITHUB_ADMIN|ghs_|github_pat_'
0
```

## 2026-12-10 UTC — Classic `GH_TOKEN` revoked

The user revoked the classic `GH_TOKEN` and deleted it from Vault. On `main` no chart reads it:
the only `GH_TOKEN` left is the agents' placeholder.

```
$ git grep -n GH_TOKEN origin/main -- provisioning
provisioning/helm/senaev-com/templates/llm-workspace/_mitm-proxy.tpl:42:- name: GH_TOKEN
```

## 2026-12-10 UTC — Old repository secrets deleted; reviews of app pull requests

The user deleted the five repository secrets. Their screenshot of Settings → Secrets and
variables → Actions shows only `REMOTE_SSH_KEY` and `TG_BOT_TOKEN` in `production` and "This
repository has no secrets." The app token cannot list secrets (403), by design. No run was
queued or in progress (`gh run list --status queued|in_progress|waiting|pending` empty).

Test PR #436, opened by the app: the merge was refused with `REVIEW_REQUIRED`, also after
`check` passed. Reviews: CodeRabbit skips it ("authored by a bot without an assigned CodeRabbit
review seat"; seats need a paid plan, the user is on Free), and Codex answers the app's
`@codex review` with "create a Codex account"; the user's own comment works. A Claude review
workflow on `pull_request_target` (PR #437) was closed: the user is preparing another approach.

## 2026-12-09 19:45 UTC — Ruleset on `main` created

`main` was "protected" only by a classic rule with every option off (it blocked force pushes and
deletions) and a disabled ruleset, so the app could merge anything with green checks. The user
deleted both and created the ruleset `main`, which I checked from screenshots before saving:

```
$ gh api repos/senaev/infra.senaev.com/rules/branches/main --jq '.[].type'
deletion
non_fast_forward
required_linear_history
pull_request
required_status_checks
```

Decided: the admin bypass is "for pull requests only", so no one pushes to `main` directly,
including agents that push with the user's SSH key; "approval of the most recent push" stays off
for the same reason. The required check is taken only from GitHub Actions.

## 2026-12-09 18:15 UTC — GitHub App tokens deployed and checked; ruleset next

PR #432 was merged (`32f4a2fd`) and deployed (run 48368379640). Checked from hetzner in all five
agent containers:

```
=== senaev-claude-code / claude-code
which gh: /usr/local/bin/gh
GH_TOKEN: placeholder-mitm-proxy-adds-the-real-token
secrets in env: 0
pr list: 421,416,395
app repos: senaev/senaev.com,senaev/infra.senaev.com
direct: HTTP 401: Bad credentials (https://api.github.com/graphql)
sidecar key sha256: b11e71c2d991355c
sidecar GH_TOKEN set: no
{"time":"2026-12-09T18:06:42.040Z","event":"listening","port":3128,"hosts":"api.github.com,uploads.github.com"}
...
```

The other four print the same; all pods are Running with 0 restarts. The app is also installed
on the deprecated `senaev/senaev.com`; the user keeps it. Reading repository secrets with the app
token is refused (`Resource not accessible by integration`), as its permissions intend.

Before this, PR #435 renamed every values field that names a Vault property to end in
`VaultKey`; the rendered manifests stayed byte-for-byte the same. On `main` the only ruleset is
disabled, so nothing requires an approval before a merge: that is the next stage.

## 2026-12-09 17:30 UTC — Actions secrets on `production` deployed; a deploy key of its own

PR #429 was merged (`3d533d35`). The user created `production`: deployment branches only `main`,
administrators' bypass off, secrets `REMOTE_SSH_KEY` and `TG_BOT_TOKEN`. The first Deploy run
built and notified, but `sync-provisioning` failed: the key put into `production` was another one.

```
Identity added: (stdin) (opencode-telegram)
root@senaev.com: Permission denied (publickey,password).
```

The repository secret it replaced was the user's own key (`senaev@personal-mac`). Decided: CI
gets a key of its own, `github-actions-bot`, so it can be cut off without touching the user's
login. The user made it, added it to `authorized_keys` on hetzner and to `production`; the
re-run passed `sync-provisioning`. PR #434 adds its public half to `terraform/server.tf`.

## 2026-12-08 17:57 UTC — Actions secrets to `production`; GitHub App chosen as the bot

PR #428 was deployed (Deploy run 48119621937 succeeded) and checked from hetzner in all five
agent containers:

```
=== senaev-claude-code / claude-code
GH_TOKEN: placeholder
ghp_ in env: 0
gh: /usr/local/bin/gh
login: senaev
direct: Bad credentials
sidecar token sha256: 84244d79d1a76e6b
listening lines: 1
...
```

The other four print the same, and all pods are Running with 0 restarts.

The user asked how to make a restricted bot on a free account. Decided: a GitHub App (free,
fine-grained permissions, 1-hour tokens) rather than a machine user, which on a personal
repository is a collaborator with write access and needs a classic token. While checking the
workflows, a gap was found: `deploy.yml` runs on `pull_request`, and a same-repository branch
gets the repository secrets with its own workflow files, which an agent can push over SSH. First
fix, this PR: all Actions secrets move to the environment `production`, `main` only; the Obsidian
PR pre-release loses its Telegram message.

## 2026-12-08 17:13 UTC — mitm-proxy in all agent containers

PR #212 (Codex only) was merged as `2ad35a7a`; Deploy run 48079257592 succeeded. The user asked
to move the other agents too. `claude-code`, `opencode-serve`, `code-tools` and `omp-web` (OMP
only with `git`) now get the `mitm-proxy` sidecar, the gh wrapper and the placeholder
`GH_TOKEN`, the same way as Codex. The wrapper ConfigMap moved from `_codex.tpl` to
`_workspace.tpl`, once per workspace with `git`. `helm template` shows the real `GH_TOKEN` only
in the `mitm-proxy` containers of the five senaev deployments; galkin's OMP has no sidecar.

A scan of Codex's HOME found the real token in an old shell snapshot (before the deploy) and a
different token in a session log of 2026-11-22: rotating `GH_TOKEN` stays a future task, now
unblocked.

## 2026-12-08 13:00 UTC — First version: mitm-proxy only in Codex

The user decided to ship the mitm-proxy in Codex only, and not touch the other containers.
`_claude-code.tpl`, `_opencode.tpl`, `_code-tools.tpl`, `_omp-web.tpl` and `_workspace.tpl` are
back to main; the gh-wrapper ConfigMap is rendered by `_codex.tpl`. The other four agents keep
the real `GH_TOKEN` until Codex is verified; moving them is a future task.

## 2026-12-08 12:31 UTC — PR updated with main; Codex and the startup probe fixed

Main (`21e5b3d8`) was merged into the PR. Main had added Codex after this PR, with the real
`GH_TOKEN` in its env; Codex now gets the mitm-proxy sidecar like the other agents, so no agent
container has the real token. The startup probe of mitm-proxy was `tcpSocket`, which the kubelet
sends to the pod IP while the proxy listens only on `127.0.0.1`, so the sidecar would never be
ready. It is now an exec probe that connects to `127.0.0.1:3128` with `node` (which is surely in
the image; `nc` in the alpine image was not checked). The user decided not to use the cluster mTLS
here: agent and proxy talk over loopback in one pod. The Code Tools internal token was already
replaced by mTLS on main, so its row and task were updated.

## 2026-11-16 18:25 UTC — GitHub token moved into a general mitm-proxy sidecar

PR #210 (SSH) was merged and deployed: Deploy run 43828138069 succeeded. In `claude-code`:
`ssh-add -l` lists `SHA256:utim4eLj…`, `ssh -T git@github.com` answers `Hi senaev!`, `git fetch`
works, `/root/.ssh` does not exist and `/ssh-agent` is read-only. The other three containers
were not checked from here (no cluster access).

`GH_TOKEN` is a classic token (`x-oauth-scopes: repo, workflow`, no expiry) used only by `gh`.
The user chose a proxy over running `gh` in a sidecar (see README for why), and asked for a
general, light and readable "man in the middle" sidecar: `mitm-proxy/`, TypeScript run by Node 24
without dependencies or a build, `node:24-alpine` + openssl. Tests: 25 (unit rules/authority;
integration with real TLS: header replaced, other hosts only tunneled, untrusted upstream gets
nothing, absolute URL refused, plain HTTP refused, logs without secrets).

End to end against real GitHub, `node src/main.ts` locally and real `gh` with a placeholder:

```
--- gh api user (placeholder token, via proxy):
senaev
--- gh pr list:
#210 🔒️ Keep the SSH key in an ssh-agent sidecar in all LLM workspaces
#209 🐛 Mount the Claude Code SSH key where ssh looks for it
--- same placeholder without proxy:
{   (GitHub's 401 "Bad credentials" body)
--- tunnel to another host through proxy:
404 (objects.githubusercontent.com answered over the plain tunnel)
{"time":"...","event":"request","host":"api.github.com","method":"GET","path":"/user","status":200,"ms":570}
```

The rendered `gh` wrapper also worked, with `NO_PROXY=github.com` set on purpose (it unsets it).
In the rendered chart only the `mitm-proxy` containers reference the `GH_TOKEN` secret key.

## 2026-11-15 22:15 UTC — SSH part covers all four agent containers; other secrets are future tasks

The user chose to move the SSH key into the sidecar for all four containers in this PR, and to
keep the other secrets as future tasks. `opencode-serve`, `code-tools` and `omp-web` now use
`_ssh-agent.tpl` like `claude-code`. The `git-init` key copy is removed. `opencode-serve` and
`code-tools` get GitHub's published host keys in their images instead of `ssh-keyscan`, which
trusts whatever answers first. The `omp-web` and `claude-code` images already had them.
galkin's OMP has no `git` and gets no sidecar. Rendered:

```
galkin-omp-web: init= ssh-mounts=omp-web: proxy: sock-env= vols=
senaev-opencode-telegram: init=ssh-agent ssh-mounts=opencode-serve:/ssh-agent(ro) ... sock-env=opencode-serve vols=ssh-key,ssh-agent
senaev-omp-web: init=ssh-agent ssh-mounts=omp-web:/ssh-agent(ro) proxy: sock-env=omp-web vols=ssh-key,ssh-agent
senaev-code-tools: init=ssh-agent ssh-mounts=code-tools:/ssh-agent(ro) sock-env=code-tools vols=ssh-key,ssh-agent
senaev-claude-code: init=ssh-agent ssh-mounts=claude-code:/ssh-agent(ro) telegram-login: sock-env=claude-code vols=ssh-key,ssh-agent
```

Each agent container mounts only the read-only socket folder and has `SSH_AUTH_SOCK`. Only the
`ssh-agent` sidecar mounts the key. The rendered chart has no `/root/.ssh` mount.

## 2026-11-15 22:00 UTC — Stage 1 written: ssh-agent sidecar for Claude Code

Decisions:

- **Sidecar with a socket, not a hidden file.** The agent is root without approvals, so any
  file that ssh in its container can read, the agent can read too. A separate container with
  `ssh-agent` gives the agent signatures, not the key. ssh-agent accepts root peers, and all
  workspace containers run as root.
- **Native sidecar.** k3s is `v1.36.5+k3s1`, so an init container with
  `restartPolicy: Always` and a startup probe makes the agent container start only after the
  key is loaded, and restarts the sidecar on its own.
- **Image `alpine/git:latest`**, already used by `git-init` in OpenCode and Code Tools, so no
  new image. Its layers have the binaries:

  ```
  RUN /bin/sh -c apk fix &&     apk --no-cache --update add git git-lfs tig gpg less openssh patch perl ...
  usr/bin/ssh
  usr/bin/ssh-add
  usr/bin/ssh-agent
  ```

- **The socket folder is read-only in the agent container**, so the agent cannot replace the
  socket with its own. Connecting to a unix socket works on a read-only mount.

The sidecar script was run locally under `sh`, with the real key copied to a temporary folder.
GitHub was reached only through the agent (`IdentityFile=/nonexistent`):

```
probe:
256 SHA256:utim4eLjSr0KlgQ8qKvArxCOurcZ6n4nlnsqdrcwz4Y opencode-telegram (ED25519)
srw------- 1 root root 0 Nov 15 21:57 agent.sock
github via agent only:
Hi senaev! You've successfully authenticated, but GitHub does not provide shell access.
stopped on TERM
```

The probe command works, the socket is `0600` root, authentication works through the agent,
and the script stops on TERM.

## 2026-11-15 21:54 UTC — Project created, secrets listed

The user asked for a project to isolate sensitive secrets from LLM workspaces, starting with
SSH for Claude Code. The inventory in `README.md` comes from the templates in
`templates/llm-workspace/` and `values.yaml` on `main` at `cfe54649`. The SSH key, `GH_TOKEN` and the
LLM keys are readable in every agent container. The Telegram bot tokens and the OMP htpasswd
are already outside them.
