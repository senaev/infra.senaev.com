# 2026-12-12 — hostPath security hardening

- [ ] Remove the dangerous hostPath and privileged configurations found in the review, one service at a time.

## Goal

Most services keep their data in hostPath volumes on the nodes. A review of every hostPath in
`provisioning/helm` (2026-12-03) found configurations where a pod can reach beyond its own folder:
take over the node, write the data of other services, or leave files that the host or a more
trusted pod later runs. The aim is that each pod can only read and write its own folder.

## Context

The ways a pod with a writable hostPath can do harm:

- **Privileged mode:** the container sees every host device and can mount the host disk.
- **Root in the container:** without user namespaces it is root on the host's files. It can leave
  setuid-root binaries (the file owner needs no capability for that) and, with `CAP_MKNOD`,
  device nodes.
- **Shared folders:** a pod that writes a folder another, more trusted pod or host process reads
  or runs can attack that reader.
- **No size limit:** a hostPath on the node disk can fill it and evict other pods.

Findings, most severe first (status in [Plan](#plan)):

1. **Jellyfin was privileged** (`templates/jellyfin.yaml`): public on `jellyfin.senaev.com` and
   `.ru`, runs ffmpeg on torrent downloads, on senaev-media, a home node. A bug there gave root
   on the node and a foothold in the home network. Unmanic and llm-server use the same pattern
   but are disabled.
2. **Filebrowser and WebDAV mount all of `/mnt/sdb1` read-write** (`filebrowser.yaml`,
   `webdav-senaev-ru.yaml`), behind a password only. They can write the config of every other
   media service, including Jellyfin's plugin folder.
3. **Filebrowser's init container runs `chown -R 1000:1000` on all of `/mnt/sdb1`** on every
   start, so every service's files become writable by any UID 1000 pod.
4. **The LLM workspace agents run as root** (no `USER` in their Dockerfiles), without approvals,
   with internet access, and write `/k3s-cluster/volumes/*` on senaev-madrid, which also holds the
   monitoring stack.
5. **The LLM workspace Telegram login ran `claude` and `codex` with the agents' HOME**
   (`_telegram-login.tpl`). The agents could write CLI config used by the helper, which holds
   the bot token.
6. **Agent HOME folders are not per workspace:** `volumes/claude-code`, `volumes/codex`,
   `volumes/opencode-data` lack the workspace name.
7. **xray-hysteria reads Traefik's `acme.json`** (all TLS private keys) read-only.
8. **Traefik runs as root** with default capabilities.
9. **`DirectoryOrCreate` almost everywhere** silently creates a folder on a typo or a missing disk.
10. **More root containers** with writable hostPaths: linuxserver images, MinIO, ClickHouse.
11. **Node mounts:** `/mnt/sdb1` on senaev-media is `rw,relatime`, without `nosuid,nodev`.

Already done well: the telemetry pods (all capabilities dropped, read-only root, seccomp,
`/var/log/pods` read-only), `type: Directory` for Grafana and VictoriaMetrics, and the
workspace pods' dropped capabilities and seccomp.

## Plan

1. [x] **Jellyfin without privileged mode** — #442 and #463, verified on 2026-12-12. The Intel GPU
   device plugin (`templates/intel-gpu-plugin.yaml`, image republished to ghcr.io by
   `intel-gpu-plugin/Dockerfile`) gives Jellyfin `gpu.intel.com/i915`; Jellyfin keeps only
   `CHOWN, DAC_OVERRIDE, FOWNER, KILL, SETGID, SETUID`, `allowPrivilegeEscalation: false`, seccomp.
2. [x] **Filebrowser and WebDAV** — #469 and #492, verified on 2026-12-17. The media moved out
   of the qBittorrent volume to `/mnt/sdb1/media` (`downloads`, `never_remove`;
   `templates/_media.tpl`), which both apps mount once at `/data`. One mount, not one per folder:
   a move between folders is a rename, which fails across mounts (`EXDEV`). Filebrowser's init
   container chowns only its own config.
3. [ ] **LLM workspaces**, one pull request each:
   - [x] every node folder named `volumes/<workspace>-<folder>` (#500, verified on 2026-12-18);
   - [-] ~~the agents run as uid 1000~~: skipped on 2026-12-18. The agents keep running as root;
     a non-root uid stays the decision of whoever runs a workspace (#508, closed);
   - [x] give the Telegram login helper its own HOME and share credentials through dedicated
     mounts (#515). #523 fixed device login after this change, and the user verified Codex
     pairing on 2026-12-19.
   - [ ] enforce owner-only permissions (`0600`) when publishing shared Codex device credentials
     (#524). Verify after deployment.
4. [ ] **Traefik and xray-hysteria:** Traefik non-root with `NET_BIND_SERVICE` only; a certificate
   for xray-hysteria's own hostname instead of all of `acme.json`.
5. [ ] **The rest of the root containers and `DirectoryOrCreate`:** non-root UIDs, dropped
   capabilities, `type: Directory` for paths that must exist.
6. [ ] **Node level** (sensitive nodes: ask first, one node at a time): `nosuid,nodev` on the
   filesystems behind hostPaths; `device_ownership_from_security_context` in containerd, so the GPU
   device in Jellyfin is not owned by group `root`; consider user namespaces (`hostUsers: false`).
   Unmanic and llm-server move to the GPU plugin before they are enabled again.

## Verification

For each step: the deploy succeeds, the pods are Ready without restarts, the service works from
the user's side, and the rendered manifest no longer has the finding. For Jellyfin: playback with a
forced transcode logs an ffmpeg command with `-init_hw_device qsv` and `h264_qsv`.

After #524 deploys, complete a fresh `/codex_auth`, verify that the shared `auth.json` has mode
`0600`, and confirm that `/codex_pair` works. The prompt API can make the pod Ready while the
remote-control daemon still waits for credentials.

## Result

Steps 1 and 2, workspace folder naming, and Telegram login HOME isolation are complete. Shared
Codex credential permissions still need live verification, and steps 4–6 remain open. See
[project-worklog.md](project-worklog.md).
