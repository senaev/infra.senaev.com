# 2026-12-12 — hostPath security hardening

- [x] Remove the dangerous hostPath and privileged configurations found in the review, one service at a time.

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
7. **xray-hysteria mounted Traefik's `acme.json`** read-only, exposing all private keys in the
   node's ACME store to the VPN pod.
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
3. [x] **LLM workspaces**, one pull request each:
   - [x] every node folder named `volumes/<workspace>-<folder>` (#500, verified on 2026-12-18);
   - [-] ~~the agents run as uid 1000~~: skipped on 2026-12-18. The agents keep running as root;
     a non-root uid stays the decision of whoever runs a workspace (#508, closed);
   - [x] give the Telegram login helper its own HOME and share credentials through dedicated
     mounts (#515). #523 fixed device login after this change, and the user verified Codex
     pairing on 2026-12-19.
   - [x] manage paired Codex devices through `/codex_pair` in the owner's private chat
     ([#526](https://github.com/senaev/infra.senaev.com/pull/526/changes), deployed on 2026-12-19).
     The command lists devices and offers per-device unpairing and **Pair another device**. It
     sends a pairing code immediately when the list is empty. The bot uses the existing daemon
     Unix socket for the list and revocation.
   - [x] enforce owner-only permissions (`0600`) when publishing shared Codex device credentials
     ([#524](https://github.com/senaev/infra.senaev.com/pull/524/changes), deployed on 2026-12-19).
     The helper sets the mode before writing to a temporary file on the shared mount, renames
     the file into place, then restores its `auth.json` symlink.
   - [x] verify the shared file mode after a fresh production device login (2026-12-20).
   - [x] Remote Control recovers after logging out and back in through Telegram
     ([#529](https://github.com/senaev/infra.senaev.com/pull/529/changes), verified on 2026-12-20).
     The helper re-enables a disabled Remote Control after a login, at startup and in its login
     check; `/codex_pair` worked afterwards.
4. [x] **Traefik and xray-hysteria**
   - [x] Isolate xray-hysteria's TLS key ([#530](https://github.com/senaev/infra.senaev.com/pull/530/changes),
     deployed and verified on 2026-12-20). A dedicated exporter on FirstVDS reads Traefik's ACME
     store and atomically publishes a `0600` PEM bundle for `senaev.ru`. A NetworkPolicy denies
     ingress and egress for the exporter, and service account token automount is disabled. Xray
     mounts only the export directory, read-only. Traefik still issues and renews the certificate.
   - [x] Run Traefik as a non-root user ([#576](https://github.com/senaev/infra.senaev.com/pull/576/changes),
     deployed on 2026-12-30, verified on 2026-12-31). Traefik and the certificate exporter run as
     uid 65532 (`global.traefikAcme.ownerUid`) with no capabilities. Instead of `NET_BIND_SERVICE`,
     the pod sysctl `net.ipv4.ip_unprivileged_port_start=80` lets Traefik bind 80 and 443: a
     non-root process does not get added capabilities as effective ones. A root init container
     with `CHOWN` alone hands the ACME store, and the exporter's folder, to that uid on each start.
5. [x] **The rest of the root containers and `DirectoryOrCreate`:** non-root UIDs, dropped
   capabilities, `type: Directory` for paths that must exist.
   - [x] ([#795](https://github.com/senaev/infra.senaev.com/pull/795/changes), verified on
     2026-12-31) `type: Directory` for the data of single services: obsidian-sync (vault and sync state),
     n8n, Prowlarr, cluster-helper, ClickHouse logs and MinIO (off). A missing folder now stops
     the pod (`hostPath type check failed`) instead of starting it on an empty one: on a new node
     or cluster, create the folder, or restore it from a backup, first. `DirectoryOrCreate`
     stays where the service makes the folder itself or it holds only a cache: Traefik's ACME
     store, the Hysteria export, the Fluent Bit and OpenTelemetry buffers, `/var/run/cdi`, and
     the LLM workspace folders, so that a new workspace needs no folders made by hand.
   - [x] Non-root, one service at a time (verified on 2027-01-01):
     - ClickHouse logs ([#801](https://github.com/senaev/infra.senaev.com/pull/801/changes)):
       runs as uid 101, the user of its image, which already owned the data. No capabilities,
       read-only root, no init container.
     - Prowlarr ([#802](https://github.com/senaev/infra.senaev.com/pull/802/changes)) and
       qBittorrent ([#803](https://github.com/senaev/infra.senaev.com/pull/803/changes)): the
       non-root mode of the linuxserver images, as uid 1000, with no capabilities, no privilege
       escalation and a read-only root. s6 needs `/run` owned by the user, so it is an emptyDir
       that the init container hands over. The init containers stay root, with only `CHOWN`,
       `DAC_OVERRIDE` (and `FOWNER` for Prowlarr's `chmod`).
     - Left as they are: Jellyfin, whose image supports neither non-root nor a read-only root;
       MinIO, which is off.
6. [x] **Node level** (sensitive nodes: ask first, one node at a time): `nosuid,nodev` on the
   filesystems behind hostPaths; `device_ownership_from_security_context` in containerd, so the GPU
   device in Jellyfin is not owned by group `root`; consider user namespaces (`hostUsers: false`).
   Unmanic and llm-server move to the GPU plugin before they are enabled again.
   - `nosuid,nodev` on `/k3s-cluster/volumes` (a bind mount onto itself, since it is on the
     system disk) on hetzner, senaev-madrid and senaev-media, and on the media disks
     `/mnt/media` (senaev-madrid) and `/mnt/sdb1` (senaev-media), all in `/etc/fstab`. Not
     `noexec`: the LLM agents run code from their `/code` folder inside `volumes`.
   - New nodes get the `volumes` mount from `provisioning/common/protect-volumes.sh`, which both
     bootstrap scripts run
     ([#833](https://github.com/senaev/infra.senaev.com/pull/833/changes)). The media disks are
     mounted by hand, so their fstab lines carry the options by hand too.
   - Dropped: `device_ownership_from_security_context`. It gives a device the user and group of
     the container, and the Jellyfin container runs as root (its image starts as root and
     switches to uid 1000 itself), so the device would stay `root`-owned, at the price of a
     `k3s-agent` restart on a home node. It is worth it only if Jellyfin runs as a non-root user.
   - Not done here: user namespaces (`hostUsers: false`), a project of its own.

## Verification

For each step: the deploy succeeds, the pods are Ready without restarts, the service works from
the user's side, and the rendered manifest no longer has the finding. For Jellyfin: playback with a
forced transcode logs an ffmpeg command with `-init_hw_device qsv` and `h264_qsv`.

After a fresh device login through `/codex_auth`, use `stat -c '%a' /codex-credentials/auth.json`
from either container. The expected result is `600`, including when the login replaces a previous
shared file. Check that the helper's `$CODEX_HOME/auth.json` points to the shared file again and
that `codex login status` in the Codex container reports a login. Confirm that `/codex_pair` lists
existing devices or provides a code for the first device. The prompt API can make the Codex pod
Ready while the remote-control daemon still waits for credentials. Repeat these checks when
upgrading the Codex CLI.

For xray-hysteria, confirm that the rendered Xray pod mounts only its own export directory
read-only and that both Xray and the exporter are Ready. Check profile 1 against its direct
control in [Grafana](https://grafana.senaev.com/d/vpn-probes/vpn-probes-e28094-russia), including
requests after the first hourly certificate reread is due.

## Result

Steps 1 and 2, workspace folder naming, and Telegram login HOME isolation are complete. The
Telegram bot handled a live `/codex_pair` after #526. On 2026-12-20, a fresh Telegram login
published a new shared `auth.json` with mode `0600`, the Codex agent's symlink resolved to it,
and `codex login status` confirmed a ChatGPT login. The daemon then had Remote Control disabled;
after #529 the helper re-enabled it and `/codex_pair` worked. Step 3 is complete.

Xray's TLS key isolation is deployed. In the first 70 minutes, FirstVDS Hysteria2 passed all 25 VPN
probes, including three after the first hourly reread was due. Xray and the exporter stayed Ready
with zero restarts. A production certificate renewal remains unverified.

Traefik runs as a non-root user since 2026-12-30. Both Traefik pods, Xray and the exporter came
back Ready on their own after FirstVDS rebooted, Traefik logged no permission, port or ACME
errors, and profile 1 kept passing. Step 4 is complete.

Step 5 is complete. The data folders of single services must exist, and ClickHouse logs,
Prowlarr and qBittorrent run without root and without capabilities, on read-only roots. All of
them came back on their existing data.

Step 6 is complete, and with it the project. The hostPath data folders and the media disks of
every node are mounted `nosuid,nodev`, so a file that a pod writes there cannot become a
set-user-ID program or a device on the node; new nodes get it from the bootstrap scripts. See
[project-worklog.md](project-worklog.md).
