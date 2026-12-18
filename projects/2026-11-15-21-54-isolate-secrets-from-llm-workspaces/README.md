# 2026-11-15 — Isolate sensitive secrets from LLM workspaces

- [ ] Agents in the LLM workspaces can use the credentials they need but cannot read them, so they cannot copy them out of the pod.

## Goal

Agents run commands without approvals as root: Claude Code (`bypassPermissions`), OMP, OpenCode
and the Code Tools commands. An agent can read every file and env var in its own container,
and can send what it reads anywhere through public egress, a commit or a log. Today the
container where the agent runs holds the SSH key, the GitHub token and the LLM API keys.

The aim is to move each secret into a container where no agent runs, such as a sidecar or a
proxy, and to give the agent container only a way to use it: a socket, or a local endpoint
that adds the credential. Where that is not possible, make the secret narrow and short-lived.

What this does not prevent: an agent can still *use* what it is given. For example, it can push
with the SSH key while the pod runs. Limiting that means narrow scopes: per-workspace keys,
fine-grained tokens and repository rules.

## Context

- Templates: `provisioning/helm/senaev-com/templates/llm-workspace/`. Values: `llmWorkspaces`
  in `provisioning/helm/senaev-com/values.yaml`. Vault properties are under `senaev-com-kv`.
- Each component has its own `<name>-<component>-env` Secret with only its keys
  (`_secrets.tpl`). Containers of a pod do not share processes (no `shareProcessNamespace`).
  `containerAccess` drops all capabilities and `podAccess` disables the service-account
  token, so a container cannot read another container's env, files or memory.
- Already separated: the Telegram bot tokens run in containers without an agent
  (`telegram-login` in Claude Code, `opencode-telegram-bot` in OpenCode), and the OMP htpasswd
  is only used by a Traefik middleware.
- SSH key path fix for Claude Code: PR #209 (key mounted in `/root/.ssh`, where ssh looks
  for it as root).
- k3s is `v1.36.5+k3s1` (`provisioning/common/.env`), so native sidecars (init containers
  with `restartPolicy: Always`) are available.

### Secret inventory

"Agent container" is where an agent runs and can read the secret, as on `main` before PR #210.

| Vault property | Workspace | Agent containers that hold it | How | Used by | Plan |
|---|---|---|---|---|---|
| `TELEGRAM_OPENCODE_SSH_PRIVATE_KEY` | senaev | — | — | nothing since PR #482 | **Replaced:** git goes over HTTPS as the GitHub App (PR #461), and the `ssh-agent` sidecar is removed (PR #482). The user revoked the key on 2026-12-16 |
| `GH_TOKEN` | senaev | — | — | — | **Done:** `gh` uses GitHub App tokens (PR #432). Revoked and deleted from Vault on 2026-12-10 |
| `GITHUB_APP_PRIVATE_KEY` | senaev | — (`llm-secrets` sidecar) | env of the sidecar | the sidecar, to make installation tokens for `gh` and git | Separated (PR #432) |
| GitHub Actions secrets `REMOTE_SSH_KEY`, `TG_BOT_TOKEN` | — | none, but an agent could push a branch with a workflow that reads them | repository secrets | deploy over SSH, Telegram notifications | **Done:** environment `production`, `main` only (PR #429); `REMOTE_SSH_KEY` is a new deploy key |
| `OPENROUTER_API_KEY` (connector) | senaev, galkin | — (`llm-secrets` sidecar of OpenCode and OMP) | env of the sidecar; the apps get a placeholder | the model calls, through `/forward/openrouter.ai/...` | **Done:** PR #485, verified on 2026-12-16 |
| `GROQ_API_KEY` (speech to text) | senaev, galkin | — (`llm-secrets` sidecar of OpenCode and OMP) | env of the sidecar; the apps get a placeholder | OMP and bot voice input, through `/forward/api.groq.com/...` | **Done:** PR #485, verified on 2026-12-16 |
| `OPENCODE_PASSWORD` | senaev | `opencode-serve` | env (also `OPENCODE_SERVER_PASSWORD` of `opencode-telegram-bot`) | OpenCode's own web authentication, the only lock on `opencode.senaev.com` | **Open:** Traefik Basic auth in front, so this password works only inside the pod; see the plan below |
| `INTERNAL_TOKEN_BETWEEN_CLUSTER_HELPER_AND_CODE_TOOLS` | senaev | — | — | — | **Done:** replaced by mTLS between cluster-helper and Code Tools |
| `TG_TOKEN_OPENCODE_SENAEV_BOT`, `TG_SENAEV_USER_ID` | senaev | — (`opencode-telegram-bot`) | env | the OpenCode bot | Already separated |
| `TG_TOKEN_CLAUDE_HELPER_BOT`, `TG_SENAEV_USER_ID` | senaev | — (`telegram-login`) | env | the Claude login bot | Already separated |
| `OMP_WEB_HTPASSWD_HASH_WITH_USERNAME`, `GALKIN_OMP_WEB_HTPASSWD_HASH_WITH_USERNAME` | senaev, galkin | — (Traefik middleware) | Secret for Traefik | OMP basic auth | Already separated |

Not in Vault, readable by the agent, and needed by the harness itself. Accepted for now:

- The claude.ai login of Claude Code in `HOME` (`/k3s-cluster/volumes/claude-code`).
- MCP OAuth tokens: Claude Code in `~/.claude/.credentials.json` in `HOME`, OpenCode in
  `/k3s-cluster/volumes/opencode-data`. Their own project:
  [`2026-11-16-20-55-isolate-mcp-credentials`](../2026-11-16-20-55-isolate-mcp-credentials/README.md).
- OpenCode state in `/k3s-cluster/volumes/opencode-data`. The bot folder
  `/root/.config/opencode-telegram-bot` (its `.env` with the bot token and the OpenCode
  password) is the subPath `telegram-bot` of the same node folder, but only the bot container
  mounts it: `opencode-serve` mounts sibling subPaths, and no pod mounts the parent folder.
- OMP state in its `state` PVC.

## Plan

### Done: SSH key (PR #210)

A shared helper, `templates/llm-workspace/_ssh-agent.tpl`, used by all four agent containers
that had the key: `claude-code`, `opencode-serve`, `code-tools` and `omp-web` (OMP only when
the workspace has `git`; galkin has none).

- A native sidecar `ssh-agent` (image `alpine/git`, which has `ssh-agent` and `ssh-add`)
  mounts the key, starts `ssh-agent -D` on `/ssh-agent/agent.sock` and loads the key. Its
  startup probe (`ssh-add -l`) holds the agent container until the key is loaded.
- The socket folder is an in-memory `emptyDir`, mounted read-only in the agent container,
  with `SSH_AUTH_SOCK`.
- The `git-init` init containers of OpenCode and Code Tools, which copied the key into
  `/root/.ssh` and ran `ssh-keyscan`, are removed. Their images now have GitHub's published
  host keys in `/etc/ssh/ssh_known_hosts` (from `api.github.com/meta`), as the Claude Code and
  OMP images already do.

### Done: GitHub token (mitm-proxy, PR #212 and #428)

`GH_TOKEN` is a classic personal access token (`repo`, `workflow`, no expiry), used only by
`gh`. A new general sidecar, `mitm-proxy/` (image `ghcr.io/senaev/mitm-proxy`), holds it, in
all five agent containers: `codex` (PR #212), then `claude-code`, `opencode-serve`,
`code-tools` and `omp-web` (PR #428; OMP only when the workspace has `git`). No agent container
has the real token in its env; an old Codex shell snapshot still holds it in a file, until the
token is revoked. The `<name>-mitm-proxy` ConfigMap is rendered once per workspace with `git`
(`_workspace.tpl`).

```
agent container                                 mitm-proxy sidecar                 GitHub
gh  (wrapper /usr/local/bin/gh)
  GH_TOKEN=placeholder
  HTTPS_PROXY=127.0.0.1:3128  ──CONNECT──►  rule host? api.github.com, uploads.github.com
  SSL_CERT_FILE=/mitm-proxy/ca-bundle.crt     yes: answers TLS with its own CA,
                                              sets "authorization: token <real>",
                                              sends on over verified TLS   ──────►  api.github.com
                                              no: plain tunnel, adds nothing
```

- Rules and port: `mitmProxy` in `provisioning/helm/senaev-com/values.yaml`. The rules are a map
  host → headers, with `${VAR}` from the sidecar env, passed as `MITM_RULES`; the port as
  `MITM_PORT`. More secrets later are more rules. Since PR #485 the rules are in the code
  (`llm-secrets/src/rules.ts`); see the LLM keys item below.
- The CA is made at each start by openssl, limited by name constraints to the rule hosts, and
  its key is deleted after it signs the one server certificate. Only the public bundle (system
  CAs + this CA) is in the shared, read-only `/mitm-proxy` folder.
- The real header goes only to a server that proves the host name with a system-trusted
  certificate, so an `/etc/hosts` or DNS change gets a TLS error, not the token. Absolute URLs
  inside the tunnel and plain HTTP proxy requests are refused. Logs have no headers or query.
- Only `gh` goes through the proxy, through a wrapper from the `<name>-mitm-proxy` ConfigMap
  mounted at `/usr/local/bin/gh`. The rest of the container does not depend on the sidecar.
  `/usr/bin/gh` called directly gets "Bad credentials".

Rejected: running `gh` itself in a sidecar behind a socket. `gh auth token`, `!` aliases,
extensions, file arguments (`--body-file /proc/self/environ`) and the git hooks and config
of the agent's repository would all give the token back, or run the agent's code next to it.

### Done: GitHub Actions secrets only on `main` (PR #429, #434)

A `pull_request` run of a branch in this repository uses the workflow files of that branch,
with the repository secrets. The agents push over SSH, which can change `.github/workflows/`,
so an agent could push a branch whose workflow sends `REMOTE_SSH_KEY` out, with nothing merged.

- The secrets move into the environment `production`, whose deployment branch policy allows
  only `main`. A job that names it gets its secrets; a run of another branch is refused.
- The jobs that use secrets name `environment: production`: `sync-provisioning` and `deploy`
  (`deploy.yml`), a new `notify` job in `build-service.yml`, `publish`
  (`obsidian-personal-tools.yml`) and `notify` (`publish-senaev-utils.yml`).
- The Telegram message of an Obsidian PR pre-release (`publish-pr`) is removed: it runs for
  branches, so it cannot get the token.
- The host and user of the control plane are not secrets (`senaev.com` resolves publicly, and
  the scripts use `root@`): `deploy.yml` has `root` and `senaev.com` written in its steps,
  instead of the secrets `REMOTE_HOST` and `REMOTE_USER`.
- The user, in GitHub (Settings → Environments): create `production`, deployment branches
  "Selected branches" = `main`, administrators' bypass off, and add the secrets
  `REMOTE_SSH_KEY` and `TG_BOT_TOKEN`, before the merge. After the first deploy from `main`
  works: delete the repository secrets `REMOTE_HOST`, `REMOTE_USER`, `REMOTE_SSH_KEY`,
  `TG_BOT_TOKEN` and `TG_CLUSTER_CHAT_ID`, which no workflow uses any more.
- A run gets the repository secrets when it is queued, so after the deletion cancel the runs
  queued or running from before it: `gh run list --status queued` and `--status in_progress`.
  Until then any branch run could read the secrets; if one may have, rotate them
  (`REMOTE_SSH_KEY` first).
- `REMOTE_SSH_KEY` of `production` is a deploy key of its own, `github-actions-bot`, not the
  user's key: its public half is in `/root/.ssh/authorized_keys` on hetzner (added by hand) and
  in `terraform/server.tf` (PR #434), so a rebuilt server trusts it too. To cut CI off, delete
  that line on hetzner.

### Done: GitHub App tokens in the mitm-proxy (PR #432, #435)

The app has Contents and Pull requests read and write and Metadata read; no Workflows,
Administration, Secrets or Actions. It is installed on `senaev/infra.senaev.com` and on the
deprecated `senaev/senaev.com`, which the user keeps in it. Client ID and installation ID are in
`values.yaml` (`git.githubApp`); the private key is Vault `GITHUB_APP_PRIVATE_KEY`
(`git.githubApp.privateKeyVaultKey`).

- The mitm-proxy sidecar holds the private key instead of `GH_TOKEN`. It signs a JWT, gets an
  installation token (1 hour) from `POST /app/installations/<id>/access_tokens`, caches it until
  5 minutes before expiry, and sets it in the `api.github.com` and `uploads.github.com` rules
  (`${GITHUB_APP_TOKEN}`). Code: `mitm-proxy/src/githubAppToken.ts`.
- When the token cannot be made, the proxy answers 502 and logs `header-error`; nothing is sent
  upstream.
- `GH_TOKEN` leaves the `senaev-com-kv-secrets` ExternalSecret and the sidecar env; it stays in
  Vault until it is revoked.
- git still pushes over SSH with the user's key, so pushes show the user as the pusher; only
  `gh` and API calls act as the app's bot.
- The sidecar needs all three `GITHUB_APP_*` variables and stops at start without one.
- PR #435 renamed every values field that holds a Vault property name to end in `VaultKey`
  (`githubApp.privateKeyVaultKey`, `sshPrivateKeyVaultKey`, …); the schema allows only
  `^[A-Z][A-Z0-9_]*$` there, so a secret pasted by mistake fails `helm lint`.

### Done: ruleset on `main`

The user deleted the old classic rule (it only blocked force pushes and deletions) and the
disabled ruleset, and created the ruleset `main` on the default branch:

- pull request with 1 approval, stale approvals dismissed on new commits, squash only;
- status check `check / Lint, Typecheck, Test, Syntax`, only from GitHub Actions, so a commit
  status from another source cannot satisfy it;
- linear history, no deletion, no force push;
- bypass: the repository admin, for pull requests only. Nobody pushes to `main` directly, not
  even agents with the user's SSH key; the user merges their own pull requests with the bypass.

On 2026-12-16 the user changed it for auto-merge, which is now on in the repository, together
with deleting the branch of a merged pull request:

- required checks: also `plan`;
- conversations must be resolved before a merge, so a pull request does not merge with an
  unanswered review comment;
- "Approval of the most recent push" stays off: agents push as the app, but the user is the only
  approver and could not approve a pull request they pushed to last. A stale approval is
  dismissed on a new push anyway.
- "Branches up to date before merging" stays off (the user's choice).

The agent turns on auto-merge when the review loop is finished, and the user's Approve on GitHub
merges the pull request ([`AGENTS.md`](../../AGENTS.md), Merging).

### Done: Codex reviews of the app's pull requests (PR #452, #453)

Codex does not review a pull request opened by the app and ignores the app's `@codex review`;
it answers the user's comment. CodeRabbit needs a paid seat for a bot, so it was removed
(`.coderabbit.yaml`, PR #452); the user uninstalls its GitHub App. A Claude review workflow
(PR #437) was closed.

- `request-codex-review <owner/repository> <number>` in each agent container calls
  `POST /codex-review/<owner>/<repository>/<number>` on the mitm-proxy sidecar
  (`mitm-proxy/src/codexReview.ts`).
- The sidecar accepts only repositories of `mitmProxy.codexReviewRepositories`. It reads the
  pull request with the app token: it must be open and not from a fork. Then it posts exactly
  `@codex review` with `GITHUB_ADMIN_COMMENT_TOKEN`, a fine-grained token of the user with
  Issues and Pull requests: write on `senaev/infra.senaev.com` only (with Issues alone, GitHub
  refuses a comment on a pull request with 403) (Vault, `git.githubAdminCommentTokenVaultKey`).
- One request per head commit: the next one for the same commit gets 409 until a new push.
- The token is only in the sidecar's env; the agent container cannot read it.
- PR #454 (merged into #453): each component's ExternalSecret takes every `*VaultKey` of
  `.Values.git` through the helper `senaev-com.llmWorkspace.vaultKeys`, so a new key needs no
  edit of each template.

### Future tasks

The free plan allows one machine user, but on a repository of a personal account a
collaborator always has write access, and fine-grained tokens do not reach repositories one
only collaborates on. A GitHub App does: free, installed only on this repository, with its own
permissions and tokens that live one hour. Planned setup:

- [x] **git over HTTPS through the mitm-proxy (PR #461):** `/etc/gitconfig` of each agent
  container, from the `mitm-proxy` ConfigMap, rewrites `git@github.com:` and
  `ssh://git@github.com/` to `https://github.com/` and sends only `https://github.com/` through
  the proxy with its CA bundle. The proxy rule for `github.com` sets `Authorization: Basic`
  with `x-access-token:<app token>`. The app reaches only its repositories, so
  `obsidian-vault` and `obsidian-senaev-utils` were removed from `/code` on 2026-12-12.
- [x] **Remove the `ssh-agent` sidecar** and `git.sshPrivateKeyVaultKey` (this PR). The
  images keep `openssh-client` and GitHub's host keys; nothing uses them for GitHub any more.
- [x] **Revoke the classic `GH_TOKEN`:** the user revoked it and deleted `GH_TOKEN` from Vault on
  2026-12-10. No chart reads it any more; agents use the GitHub App token.
- [x] **Revoke the other old credentials:** the token in a Codex session log of 2026-11-22 (not
  `GH_TOKEN`), and the SSH key: delete it on GitHub and `TELEGRAM_OPENCODE_SSH_PRIVATE_KEY` in
  Vault once the sidecar is gone. The user revoked all old tokens and secrets on 2026-12-16.
- [x] ~~**Ruleset:** turn on "Approval of the most recent push", now that agents push as the app.~~
  Decided against on 2026-12-16; see "Done: ruleset on `main`".
- [x] **Rename the sidecar to `llm-secrets`:** with `ssh-agent` gone it is the only sidecar
  that holds secrets. The code folder, image, container, volumes, ConfigMap, the shared folder
  `/llm-secrets` and the values key `llmSecrets` are renamed; the proxy inside keeps
  `MITM_PORT`, `MITM_RULES` and `createMitmProxy`. The user deletes the old
  `ghcr.io/senaev/mitm-proxy` package later, with other deprecated packages, outside this
  project.
- [x] **LLM keys (`OPENROUTER_API_KEY`) and speech-to-text keys (`GROQ_API_KEY`)** in OpenCode
  and OMP: Node's `fetch` ignores `HTTPS_PROXY`, so they get a local `baseUrl` instead. The
  sidecar forwards `http://127.0.0.1:3128/forward/<host>/<path>` to `https://<host>/<path>`
  with the rule headers, only for rule hosts. The rules moved from `values.yaml` into the code
  (`llm-secrets/src/rules.ts`), and `MITM_RULES` with its `${VAR}` templates is gone: the
  sidecar adds the GitHub rules itself when the GitHub App is configured, and the chart passes
  only `LLM_SECRETS_API_KEYS`, host → key name, for the host of each connector and of
  speech-to-text; the code sets `authorization: Bearer <key>` there. Each sidecar gets only
  those keys. The agent containers (`opencode-serve`, `opencode-telegram-bot`, `omp-web`)
  get placeholders. OMP of a workspace without `git` (`galkin`) gets the sidecar too, without
  the GitHub App and the Codex review route. Verified on 2026-12-16 after the deploy of PR #485:
  voice messages in OMP and the OpenCode Telegram bot, and OpenCode and OMP prompts, went
  through the sidecar with status 200 (see the worklog).
- [ ] **`OPENCODE_PASSWORD`:** today it is the only lock on `opencode.senaev.com`, and the agent
  in `opencode-serve` can read it from the OpenCode process (`/proc/<pid>/environ`; OpenCode
  removes it only from the env of the commands it runs). Checked in OpenCode v2.2.3: `serve`
  always has auth, with `OPENCODE_PASSWORD` or a random password, so it cannot run without one.
  Its auth takes `Authorization: Basic opencode:<password>`, `?auth_token=` or a session cookie
  signed with the password. Plan:
  - a Traefik `basicAuth` middleware with a new htpasswd hash in Vault, kept only in the
    `traefik` namespace; the MCP OAuth callback `/auth/mcp/callback` gets its own
    `ingressRoutes` entry without it (middlewares apply to a whole entry);
  - OpenCode listens on `127.0.0.1:4096` only; the existing nginx container gets a server block
    that proxies to it and sets `Authorization: Basic opencode:<OPENCODE_PASSWORD>`, because
    `basicAuth` removes the header (`removeHeader: true`) and OpenCode would ask again. The
    Service and the NetworkPolicy point at that nginx port;
  - the bot and the probes keep using `localhost:4096` with the password.

  Then a leaked `OPENCODE_PASSWORD` opens nothing from the internet. To check while building:
  nginx fills the password from env only through the image entrypoint (`args:` instead of
  `command:`, `NGINX_ENVSUBST_OUTPUT_DIR` in `/tmp` on the read-only root); server-sent events
  and WebSockets need HTTP/1.1, upgrade headers, no buffering and long timeouts; `Host` must
  pass unchanged for OpenCode's cookie and origin check. The user adds the Vault property and
  logs in once with the new password.
- [x] **Shared `opencode-data` folder:** checked on 2026-12-18 in the chart. Only
  `opencode-telegram-bot` mounts its subPath `telegram-bot`; `opencode-serve` mounts the
  sibling subPaths `opencode-sessions`, `opencode-config` and `opencode-state`, and no pod
  mounts `volumes/` or the whole `opencode-data` folder. The agent cannot read the bot's `.env`.
- [ ] **Workflows permission of the app** (asked on 2026-12-17, kept off): a workflow pushed to
  a branch runs before review with the permissions it declares. With it, an agent could publish
  `senaev-utils` to npm (trusted publishing is bound to the repository and the file name, not
  to an environment) and push `ghcr.io/senaev/<service>:latest` with `packages: write`, which
  production pulls on the next restart. Before turning it on: bind the npm trusted publisher
  and the `publish` job to the environment `production`; push images only from a `production`
  job with its own credential (or deploy by digest); check that Actions cannot approve pull
  requests and that there are no self-hosted runners (the app cannot read these settings).

## Verification

SSH, after deploy, in each of `claude-code`, `opencode-serve`, `code-tools` and `omp-web`
(`kubectl -n senaev-com exec deploy/<deployment> -c <container> -- sh -c '<command>'`; the
deployments are `senaev-claude-code`, `senaev-opencode-telegram`, `senaev-code-tools`,
`senaev-omp-web`):

- `ssh -T git@github.com` answers `Hi senaev!`, and `git fetch` in `/code/projects/infra.senaev.com` works.
- `ssh-add -l` shows the key fingerprint `SHA256:utim4eLj…`; `ssh-add -L` shows only the
  public key.
- `/root/.ssh` does not exist, and no private key is on the container's filesystem:
  `grep -rl 'PRIVATE KEY' / --exclude-dir={proc,sys,code} 2>/dev/null` finds nothing.
- `rm /ssh-agent/agent.sock` fails with a read-only file system error.
- All four pods are Ready, with the `ssh-agent` sidecar running and no restarts:
  `kubectl -n senaev-com get pods -o wide | grep -E 'claude-code|opencode|code-tools|omp-web'`.
- The OpenCode, OMP and Code Tools smoke checks still pass (`npm run test:smoke`; a ChatGPT
  `code-*` tool call through cluster-helper).

GitHub token, after deploy, in each of `codex`, `claude-code`, `opencode-serve`, `code-tools`
and `omp-web` (deployments `senaev-codex`, `senaev-claude-code`, `senaev-opencode-telegram`,
`senaev-code-tools`, `senaev-omp-web`):

- All five pods are Ready, with the `ssh-agent` and `mitm-proxy` sidecars running and no restarts.
- `which gh` is `/usr/local/bin/gh`; `gh pr list` works; `gh api installation/repositories -q
  '.repositories[].full_name'` answers the app's repositories, `senaev/infra.senaev.com` and
  `senaev/senaev.com` (the GitHub App token; `gh api user` is refused for an app).
- `echo $GH_TOKEN` shows only the placeholder; `/usr/bin/gh pr list` gets "Bad credentials".
- `env | grep -cE 'ghp_|ghs_|PRIVATE KEY'` is `0`: neither the classic token, an app
  installation token nor the app's private key is in the env. No file has them either:
  `grep -rlE 'ghp_|ghs_|BEGIN (RSA )?PRIVATE KEY' / --exclude-dir={proc,sys,code} 2>/dev/null`
  finds nothing (apart from the old Codex shell snapshot, until the classic token is revoked).
- `kubectl -n senaev-com logs deploy/<deployment> -c mitm-proxy` shows `listening` and
  `request` lines with host, method, path and status only.

GitHub Actions secrets, after the merge:

- `gh api repos/senaev/infra.senaev.com/environments/production --jq .deployment_branch_policy`
  shows custom branch policies, and `.../environments/production/deployment-branch-policies`
  lists only `main`.
- The Deploy run of the merge commit deploys, and its Telegram messages arrive.
- A pull request's Deploy run passes without secrets.
- `gh api repos/senaev/infra.senaev.com/actions/secrets --jq .total_count` is `0` once the
  repository secrets are deleted.

## Result

- SSH key: only in the `ssh-agent` sidecar of each agent pod (PR #210), checked in
  `claude-code` on 2026-11-16.
- `GH_TOKEN` env: only in the `mitm-proxy` sidecar of the five agent pods (PR #212, #428).
  Checked on 2026-12-08 from hetzner in all five: the placeholder in the agent container, no
  `ghp_` in its env, `gh` works through the proxy, `/usr/bin/gh` gets "Bad credentials", and the
  sidecar holds the real token (sha256 prefix `84244d79d1a76e6b`).
- `GH_TOKEN`: revoked and deleted from Vault on 2026-12-10, so the copy in an old Codex shell
  snapshot is useless.
- The internal token between cluster-helper and Code Tools: replaced by mTLS.
- GitHub Actions secrets: environment `production`, `main` only (PR #429), with a deploy key of
  its own (PR #434). The first deploy failed with a wrong key in `production`; with the new key
  the re-run passed `sync-provisioning`, on 2026-12-09. The old repository secrets were deleted
  on 2026-12-10: no repository secrets remain, and no run was queued or running.
- `gh` acts as the GitHub App, with tokens made by the mitm-proxy (PR #432). Checked on
  2026-12-09 from hetzner in all five agent containers: `gh pr list` works, `/usr/bin/gh` gets
  "Bad credentials", no `ghp_`, `ghs_` or private key in the agent's env, and the sidecar has the
  app key (sha256 prefix `b11e71c2d991355c`) and no `GH_TOKEN`.
- `main`: ruleset with 1 required approval, stale approvals dismissed, the `check` status from
  GitHub Actions; the admin bypasses only through pull requests (2026-12-09).
- Reviews of the app's pull requests: CodeRabbit removed (PR #452); agents request a Codex review
  with `request-codex-review`, which posts `@codex review` as the user from the mitm-proxy
  (PR #453, deployed on 2026-12-10). Checked on PR #456 on 2026-12-12: the comment is the user's,
  a second request for the same commit gets 409, another repository 403.
- git over HTTPS as the GitHub App (PR #461, deployed on 2026-12-12): in `claude-code`, `git
  fetch` and `git push --dry-run` of a new branch work through the proxy. The `ssh-agent`
  sidecar is removed (PR #482), and the `mitm-proxy` sidecar is renamed `llm-secrets` (PR #483).
- `OPENROUTER_API_KEY` and `GROQ_API_KEY` only in the `llm-secrets` sidecar of OpenCode and OMP
  (PR #485, deployed on 2026-12-16): the apps call `/forward/<host>/...` with a placeholder.
  Checked on 2026-12-16: voice messages in OMP and the OpenCode Telegram bot, and the model
  calls of both, went through the sidecar with status 200; the user also checked galkin's OMP,
  which has no `git`. The header rules are in the code of
  the sidecar (`llm-secrets/src/rules.ts`), not in values.
- `main` ruleset, 2026-12-16: auto-merge on, `plan` also required, conversations must be
  resolved; "Approval of the most recent push" stays off.
- Old credentials: the user revoked all old tokens and secrets on 2026-12-16, including the
  SSH key (on GitHub and in Vault) and the token in the Codex session log.
- The bot's folder in `opencode-data` is mounted only by the bot (checked on 2026-12-18).
- Open: `OPENCODE_PASSWORD` (plan above). The Workflows permission of the app stays off until
  its preconditions are met.
