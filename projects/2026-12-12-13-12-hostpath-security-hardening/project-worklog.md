# Worklog — hostPath security hardening

## 2027-01-01 — Step 6: `nosuid,nodev` on every node (#833), project complete

- Applied by hand through node-shell, one node at a time, each after a read-only check and with
  a backup of `/etc/fstab` (`/etc/fstab.bak-hardening`):
  - hetzner, 10:47 UTC: `/k3s-cluster/volumes`. cluster-helper, n8n and obsidian-sync restarted
    later under the new mount and came up Ready, with no restarts.
  - senaev-madrid, 12:12 UTC: `/k3s-cluster/volumes` and `/mnt/media`. The first try stopped on
    its own guard: three suid copies of `mount`, `su` and `umount` in an agent's test folder
    under `senaev-code`. Nothing runs them as suid, so the guard was narrowed to device nodes,
    and they only lost the suid effect. Grafana's folders keep their setgid bit, which
    `nosuid` does not touch. The node stayed Ready.
  - senaev-media, 18:31 UTC: `/k3s-cluster/volumes` and `/mnt/sdb1`. A first request was lost
    in a cluster-helper restart; a read-only check showed that it had not run, and it was sent
    again. No device nodes or suid files there. The node stayed Ready.
- `provisioning/common/protect-volumes.sh` (#833) does the same for `/k3s-cluster/volumes` on
  every bootstrap; on these three nodes it changes nothing.
- `device_ownership_from_security_context` dropped: the Jellyfin container runs as root, so the
  GPU device would stay `root`-owned (see Plan, step 6).

- Later on 2027-01-01, the LLM workspace pods on senaev-madrid restarted under the new mount:
  Claude Code, Codex, Code Tools, both OMP web UIs, the OpenCode Telegram bot and the Telegram
  login. All of them keep their data in `/k3s-cluster/volumes`, and all came up Ready, with no
  restarts.

Not checked yet:

- A pod start under the new mounts on senaev-media; its pods take them at their next restart.
- The first ACME renewal of Traefik as uid 65532, and a production certificate renewal read by
  Xray (step 4).
- A torrent event reaching Telegram from the non-root qBittorrent (step 5).

## 2027-01-01 — Step 5 deployed and verified (#795, #801, #802, #803)

- #795 (`type: Directory`, deployed 2026-12-31 22:04 UTC): obsidian-sync, n8n, cluster-helper,
  Prowlarr and ClickHouse logs restarted on their pinned nodes and came up Ready, with no
  restarts. They used their existing data: obsidian-sync found its 202 notes unchanged, Prowlarr
  checked its existing database, n8n came up with its existing setup. All six smoke tests
  passed.
- #801, #802 and #803 rolled out together in the
  [deploy of #803](https://github.com/senaev/infra.senaev.com/actions/runs/53125079434), about
  10:27 UTC.
  - Prowlarr and both qBittorrent pods (`ekb` on senaev-media, `madrid` on senaev-madrid):
    Ready, no restarts. Their startup banner reports read-only, non-root operation.
    - Prowlarr's sidecar updated the indexers and download clients.
    - Prowlarr logged one `Failed to authenticate with qBittorrent` while qBittorrent restarted,
      and none after it.
    - The qBittorrent web UIs answer 200; Prowlarr answers 401, from its basic auth.
  - ClickHouse logs: Ready as uid 101, no restarts.
    - Its only warnings were 12 `Address already in use` for `0.0.0.0`, the same as at the
      previous start as root.
    - Rows kept arriving in `otel.otel_logs` every minute, with a peak right after the start
      when the gateway sent what it had queued.
    - Grafana's ClickHouse data source answers.
  - The smoke tests passed.

Not checked: a torrent event reaching Telegram, since no torrent was added after the deploy.

## 2026-12-31 — Traefik as a non-root user deployed and verified (#576)

[#576](https://github.com/senaev/infra.senaev.com/pull/576/changes) merged on 2026-12-30. Its own
deploy was replaced by newer commits; the
[deploy of #734](https://github.com/senaev/infra.senaev.com/actions/runs/52843106833) rolled out
traefik and vpn at about 21:38 UTC. Checks on 2026-12-31, about 09:40 UTC:

- Both Traefik pods, `xray-hysteria-firstvds` and its exporter are Ready. FirstVDS rebooted at
  09:19 UTC; Traefik there restarted once and the Hysteria pods were recreated, and all came back
  on their own, the init containers included.
- Traefik logs in Datadog since the deploy: no permission, bind or ACME errors, only client
  connection resets and timeouts of the TLS passthrough. `Testing certificate renew` ran after
  the start. Datadog has no logs from FirstVDS.
- Profile 1 (Hysteria2 on FirstVDS) passed 92–100% of each check over 12 hours, and all of them
  now.
- `npm run test:smoke` passed. UptimeRobot shows `senaev.com` up. `senaev.ru` has been mostly
  down for UptimeRobot since 2026-12-29, before this deploy, while it answers 200 to the smoke
  test: not caused by #576.

A production certificate renewal as the new user is still to be seen.

## 2026-12-22 — Remote Control recovery after re-login verified (#529)

The user logged Codex out and back in through Telegram on 2026-12-20 (logout 07:45 UTC, login
07:49 UTC) and reported the test done. Datadog logs for the week show the sequence:

- 08:15 UTC: two `/codex_pair` runs logged `Could not list paired Codex devices`: Remote Control
  stayed disabled after the login, as recorded at 07:50 UTC.
- 08:30 UTC: #529 merged. At 08:34 UTC the new helper started, and the Codex daemon logged
  `remote control enable requested` (`current_status=Disabled`), then `Connecting` → `Connected`
  with the existing environment, reusing the persisted enrollment.
- 08:46 UTC: `/codex_pair` was handled without a warning.

No later logout and login happened, so the recovery ran from the helper's startup check, not
right after a login with #529 already running; both paths use the same status check. The helper
logged no errors other than transient `Polling Telegram failed` network errors
(`fetch failed`, `ECONNRESET`, about 30 a day), from which polling recovers.

## 2026-12-20 17:49 UTC — Xray TLS isolation deployed and verified

The user merged [#530](https://github.com/senaev/infra.senaev.com/pull/530/changes) and asked to
observe VPN telemetry for at least an hour after rollout. The
[VPN deployment](https://github.com/senaev/infra.senaev.com/actions/runs/50626550171) finished at
12:45:47 UTC. The new exporter writes a single owner-only PEM bundle for `senaev.ru` and retains
the last valid bundle if refresh fails. Xray waits for the bundle on startup and mounts only the
export directory. All five public smoke tests passed.

During the first 70 minutes, FirstVDS Hysteria2 passed 25 of 25 matched VPN probes and TCP Reality
passed 22 of 22. Their direct controls also passed. Datadog recorded three successful Hysteria2
requests after the hourly certificate reread was due:

```text
first_check	last_check	ok	checks
2026-12-20T13:49:53Z	2026-12-20T13:50:35Z	true	3
```

At the 17:49 UTC recheck, Xray and the exporter were still Ready with zero restarts. Datadog had
recorded 105 of 105 matched Hysteria2 VPN probes passing since rollout. TCP Reality had intermittent
transfer precheck timeouts before and after deployment. Hetzner profiles 3 and 4 continued to show
VPN failures that predated rollout. All four active probe targets had intermittent scrape failures
from 14:55 to 15:00 UTC and were reporting again at the recheck.
[VPN probe telemetry](https://grafana.senaev.com/d/vpn-probes/vpn-probes-e28094-russia)

Direct exporter logs were unavailable during the check. A full production certificate renewal
remains unverified. Running Traefik as non-root is still open.

## 2026-12-20 07:50 UTC — Fresh Codex device login published private credentials

After the user logged out and back in through Telegram, `senaev-codex` confirmed that the shared
`auth.json` was newly created at 07:49:10 UTC. It was a regular file owned by `0:0` with mode
`0600`. The agent's `$CODEX_HOME/auth.json` symlink resolved to the shared file and
`codex login status` returned `Logged in using ChatGPT`. This verifies the deployed #524 fix.

The app-server daemon was running and answered over its control socket. Its pairing API reported
Remote Control as `disabled` without an environment ID, so the lookup used by `/codex_pair` could
not return a device list. The daemon settings still had `remoteControlEnabled` set to `true`.
Investigate why live Remote Control stays disabled after re-login and repeat the Telegram pairing
check once it is available.

## 2026-12-20 07:31 UTC — Existing shared Codex credentials verified

The user asked to record the production credential check after #525 merged. The check ran in
`senaev-codex`. The shared file's metadata and Codex login status were:

```text
Shared auth.json: regular file, mode=600, owner=0:0, created=2026-12-19 18:29:04.398554923 +0000, modified=2026-12-19 18:29:04.398554923 +0000
Codex HOME auth.json is a symlink to the shared file.
Logged in using ChatGPT
```

The file was private and Codex could use it. Its creation predated the #524 rollout at 20:09 UTC
on 2026-12-19, so verifying #524 still required a fresh Telegram device login.

## 2026-12-19 20:09 UTC — Private Codex credential publication deployed

The [senaev-com deployment](https://github.com/senaev/infra.senaev.com/actions/runs/50533446348/job/155926049031)
for #524 succeeded. Kubernetes metrics showed one available Telegram login replica, Ready with
zero restarts. The new pod's log aggregate recorded a clean startup:

```json
{"error":null,"fields":["pod","log_lines","starts","warnings_or_errors","pair_commands","pair_list_errors"],"values":[["senaev-llm-workspace-telegram-login-6dbd649b99-d7v26"],[1],[1],[0],[0],[0]]}
```

All five public smoke checks passed. Checking the mode of a newly published credential file
still requires a fresh production device login.

## 2026-12-19 20:03 UTC — Private Codex credential publication merged

The user merged [#524](https://github.com/senaev/infra.senaev.com/pull/524/changes) and asked to
update the documentation PR. The writer sets the exact `0600` mode before writing, including
under a restrictive umask, and atomically replaces any existing shared file on publication. The
regression test starts with a CLI file at `0644` and checks the new shared file and restored
symlink. Files already on the mount get the new mode when a fresh device login republishes them.
Production verification still needs a fresh device login and a metadata check of the shared file.

## 2026-12-19 19:26 UTC — Telegram manages paired Codex devices

At the user's request, [#526](https://github.com/senaev/infra.senaev.com/pull/526/changes) made
`/codex_pair` list existing paired devices, with a separate **Unpair** button for each and a
**Pair another device** button. With no paired devices it sends a code immediately. Run
`/codex_pair` again after claiming a code to refresh the list.

Listing and revoking use the existing Codex daemon Unix socket. Pairing code creation uses the
Codex CLI. The bot checks the owner's private chat and confirms the device is still paired in the
current environment before revoking it. The helper keeps its isolated HOME.

The [deployment](https://github.com/senaev/infra.senaev.com/actions/runs/50529310868) completed.
Kubernetes metrics showed one available replica and zero restarts. The new pod's log aggregate
recorded a startup and a live `/codex_pair` invocation:

```json
{"error":null,"fields":["pod","log_lines","starts","warnings_or_errors","pair_commands","pair_list_errors"],"values":[["senaev-llm-workspace-telegram-login-8594f8c477-rnkqn"],[3],[1],[0],[1],[0]]}
```

All five public smoke checks passed. Unpairing was exercised with simulated devices over the
Unix socket.

## 2026-12-19 18:51 UTC — Telegram login isolation and Codex credential permissions

#515 gave the Telegram login helper its own HOME, keeping agent-written settings away from the
CLIs it runs alongside the bot token. The workspace shares credentials through dedicated mounts.
The helper reaches the Codex daemon's control socket for pairing and mounts its logs read-only.

Codex CLI 0.170.0 unlinks `auth.json` during the implicit logout before device login. It then
writes a regular file in the helper's private HOME. The CLI could report success while the agent
was still waiting for the shared credentials and the remote-control daemon had yet to start.
#523 publishes the local file atomically, restores the symlink, and verifies shared login before
reporting success. Normal token refresh writes through the symlink to the shared file. The
deployment succeeded and the user confirmed `/codex_pair` worked.

The copy in #523 inherited the CLI file's permissions. #524 creates the temporary file with
owner-only permissions (`0600`) before writing credentials and then renames it into place. A
local check with dummy data exercised the replacement of an existing permissive file:

```
Real filesystem: publication replaces a 0644 destination with a 0600 file and restores the symlink.
```

The user asked in chat to track these changes in the security hardening project and to put the
documentation in a separate PR. Live verification of #524 will check the shared file mode
after a fresh `/codex_auth` and confirm that `/codex_pair` works.

## 2026-12-18 — Step 3(b) skipped: the agents stay root

#508 added a per-workspace `runAsUser` (1000 for `senaev`), moved HOME out of `/root`, and planned a
one-time `chown -R 1000:1000` of the workspace folders on senaev-madrid. CI and the Codex review
were clean. Before the merge the user decided to skip this step: the agents keep running as root,
and a non-root uid stays the decision of whoever runs a workspace. #508 was closed without the
merge; nothing changed on the node.

## 2026-12-18 13:18 UTC — Workspace folders renamed (#500)

The user approved #500. After its CI passed, node-shell on senaev-madrid renamed the four folders
(checks first: real folders, new names free, one file system), then #500 was merged:

```
drwxr-xr-x 10 root root   4096 Dec 18 13:10 senaev-claude-code
drwxrwxrwx  4 root root   4096 Nov 14 21:22 senaev-code
drwxr-xr-x  7 root root   4096 Nov 20 21:09 senaev-codex
drwx------  2 root root   4096 Dec 18 11:55 senaev-codex-daemon-socket
drwx------  7 root root   4096 Dec 16 20:57 senaev-omp-web-state
drwxr-xr-x  6 root root   4096 Nov 14 21:21 senaev-opencode-data
```

After the deploy: claude-code, codex, opencode-telegram and the Telegram login started on the new
paths, Ready with 0 restarts (kube-state-metrics). `claude auth status` in claude-code shows
`"loggedIn": true`; Codex logged `reusing persisted remote control enrollment` and `connected to
app-server remote control websocket`. On senaev-madrid none of the old names came back:

```
absent: /k3s-cluster/volumes/claude-code
absent: /k3s-cluster/volumes/codex
absent: /k3s-cluster/volumes/codex-daemon-socket
absent: /k3s-cluster/volumes/opencode-data
```

The listing also shows `claude-code-spike` (Nov 15), used by no template; left as it is. At the
user's request, AGENTS.md lost the separate Claude Code and Codex sections and every host folder
path; each is one line under Components.

## 2026-12-17 20:00 UTC — Step 3 starts with per-workspace folders

Plan for step 3, agreed in chat: three pull requests. First, every node folder of a workspace gets
the workspace name; second, all workspace containers run as uid 1000; third, the Telegram login
gets its own HOME with only the credentials. With one workspace (`senaev`) the rename changes
nothing yet; the user decided to do it anyway: "every LLM workspace should have its own prefixed
folder for every coding container". Renamed on senaev-madrid before the merge, without symlinks:
`claude-code`, `codex`, `codex-daemon-socket`, `opencode-data` → `senaev-<folder>`. `senaev-code`
and `senaev-omp-web-state` had the name already. Found while planning: every agent container runs
as root (`id` in claude-code: `uid=0(root)`), and `/code` (52G) is all owned by root.

## 2026-12-17 16:55 UTC — Step 2 done: media in `/mnt/sdb1/media`, moves work

#469 (merged 2026-12-12) gave Filebrowser and WebDAV three separate mounts: `downloads`,
`never_remove`, `converted-for-mobile`. The user then reported that moving a folder from
`downloads/completed` to `never_remove` failed in both apps: a move across two mounts is a
`rename()` that the kernel refuses (`EXDEV`), and neither app falls back to copy. A single mount
of the qBittorrent volume would have exposed its `config` (WebUI password hash, and settings that
can run a program on torrent completion), so the user chose to move the media out of it (#492).

The data moved on senaev-media before the merge, by node-shell, as a rename on one file system
(the user rejected the first version, which left symlinks at the old paths). Output:

```
/mnt/sdb1/media:
drwxr-xr-x 4 root root 4096 Dec 17 16:37 .
drwxr-xr-x 7 1000 1000 4096 Jun  6  2026 downloads
drwxr-xr-x 7 1000 1000 4096 Dec  7 16:09 never_remove
...
/mnt/sdb1/volumes/qbittorrent:
drwxr-xr-x 4 1000 1000 4096 Apr 20  2026 config
```

After the deploy of #492, on hetzner:

```
filebrowser-85888b5fb4-grhhw          1/1   Running   0   10m   senaev-media
jellyfin-767689c6d6-vgz62             1/1   Running   0   10m   senaev-media
media-server-helper-65bf7c4656-4q2pf  1/1   Running   0   10m   senaev-media
qbittorrent-787f6d6b4b-s7q7v          2/2   Running   0   10m   senaev-media
webdav-senaev-ru-8df9d458f-z62vx      1/1   Running   0   10m   senaev-media
== filebrowser /data
drwxr-xr-x    7 1000     1000          4096 Jun  6  2026 downloads
drwxr-xr-x    7 1000     1000          4096 Dec  7 16:09 never_remove
== old paths on senaev-media (should be only config)
/mnt/sdb1/volumes/filebrowser/config /mnt/sdb1/media
```

qBittorrent and Jellyfin listed the same files at their old container paths, and the recent logs
had no errors. The last line lists Filebrowser's host paths: its config and the media folder. The
user then moved a folder from `downloads/completed` to `never_remove` in both apps: it works.

## 2026-12-12 13:10 UTC — Jellyfin transcodes with QSV without privileged mode

A forced transcode on the phone started ffmpeg with the Intel GPU from the device plugin. The
player info showed:

```
Play method: Transcode
Video streams:
- 404p MPEG4 SDR (1.60 Mbps)
Audio streams:
- Russian - Dolby Digital - Mono
- English - Dolby Digital - Mono
- Japanese - Dolby Digital - Mono
```

Jellyfin logged:

```
[13:10:15] [INF] [21] MediaBrowser.MediaEncoding.Transcoding.TranscodeManager: /usr/lib/jellyfin-ffmpeg/ffmpeg -analyzeduration 200M -probesize 1G -f avi -init_hw_device vaapi=va:,vendor_id=0x8086,driver=iHD -init_hw_device qsv=qs@va -filter_hw_device qs -i file:"/media/downloads/completed/.../Kaze Tachinu ....avi" ... -codec:v:0 h264_qsv -preset veryfast ...
[13:10:14] [INF] [21] MediaBrowser.MediaEncoding.Transcoding.TranscodeManager: FFmpeg exited with code 0
```

Encoding runs on the GPU (`h264_qsv`); the XviD source is decoded in software, since Intel has
no hardware MPEG-4 Part 2 decoder. No errors after it. The earlier play on the TV was direct
play, so it did not test the GPU. Step 1 of the plan is done.

## 2026-12-12 13:03 UTC — #463 deployed: plugin Running, new Jellyfin pod took over

```
kube_node_status_allocatable{node="senaev-media", resource="gpu_intel_com_i915"} 3
intel-gpu-plugin-sgkwn  Running, restarts 0
jellyfin-6c6f6f4d6-z584z  Running, Ready, restarts 0   (old privileged jellyfin-dd6586949-d9w2w deleted)
deployment jellyfin: Available=MinimumReplicasAvailable, Progressing=NewReplicaSetAvailable
```

The deploy job still failed with `Deployment/senaev-com/jellyfin not ready. status: Failed,
message: Progress deadline exceeded`: the Deployment passed its 600 s deadline while the new pod
waited for the GPU after #442, and Helm read that status before the pod became Ready. It recovered
by itself; nothing to re-run. In the new pod the linuxserver init logged
`adding /dev/dri/renderD128 to group root with id 0`: the device is owned by gid 0 in the
container, so the Jellyfin user joined group `root` there (plan step 6).

## 2026-12-12 12:50 UTC — Docker Hub layers do not download on senaev-media: republish to ghcr.io

After #442 the plugin pod stayed in `ContainerCreating` (`Pulling image "intel/intel-gpu-plugin:0.37.3"`
for over 10 minutes). On the node:

```
registry 401 0.443265s
pull_exit=124
time="2026-12-12T12:49:02Z" level=fatal msg="pulling image: interrupted: context canceled"
```

The registry API answers, but a 5 MB image does not pull in 120 s. Intel publishes the plugin only
on Docker Hub, so #463 republishes it unchanged (pinned by digest) as
`ghcr.io/senaev/intel-gpu-plugin` through the normal CI image build. The old Jellyfin pod kept
serving meanwhile, because the new one could not get the GPU.

## 2026-12-12 12:32 UTC — senaev-media GPU facts, #442 merged

```
crw-rw---- 1 0  44 226,   0 Nov  4 11:09 card0
crw-rw---- 1 0 991 226, 128 Nov  4 11:09 renderD128
/sys/class/drm/card0/device driver=i915 vendor=0x8086 device=0x46d4
video:x:44:
render:x:991:
drwxr-xr-x 2 root root 4096 Nov  4 11:09 /var/lib/kubelet/device-plugins
kubelet.sock
/dev/sdb1 ext4 rw,relatime
```

The GPU uses `i915`, so Jellyfin requests `gpu.intel.com/i915`; the plugin can register with the
kubelet. `/mnt/sdb1` has no `nosuid,nodev` (plan step 6). The plugin values were dropped in review:
one GPU node, so the DaemonSet follows `jellyfin.vps` and is rendered with Jellyfin.

## 2026-12-10 18:00 UTC — Jellyfin first: GPU device plugin instead of privileged mode

Of the review findings, Jellyfin was the most direct path from the internet to root on a home
node (public, ffmpeg on downloaded files, privileged). It needed privileged mode only for
`/dev/dri`. Decision: Intel's GPU device plugin with `-shared-dev-num=3` (Unmanic and llm-server
can share the GPU later), Jellyfin with dropped capabilities except those its s6 init needs. The
rollout fails safe: without the GPU resource the new pod stays Pending and the old one serves.
