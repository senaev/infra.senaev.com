# Worklog

## 2026-12-26 12:15 — The project is complete

- #661 is deployed: all services of both workspaces are ready, the deploy did not restart them, and both
  alert rules about the nodes are loaded and do not fire.
- The owner checked the services in the chat: "everything works".
- The owner deleted `downloads/converted-for-mobile` of `ekb` by hand.

## 2026-12-26 12:00 — All `ekb` services use the shared templates, the old layout is removed

- #658, #659 and #660 are deployed. The services start without errors in their logs, and all eight media
  addresses on both domains answer.
- Jellyfin of `ekb`: the old process closed its database 7 seconds before the new one started, and the
  data is kept.
- The last pull request removes the unused global values and the component switches of a media workspace:
  both workspaces run every component. The alert about a node that is not ready now covers the nodes of
  both workspaces. If senaev-madrid itself is down, only the alerting heartbeat reports it, because the
  alerting stack runs there.
- Still open, needs the owner:
  - a login and playback in Jellyfin, and a login in Filebrowser and WebDAV, on both domains;
  - a torrent file sent to each chat;
  - what to do with `downloads/converted-for-mobile` of `ekb`.

## 2026-12-26 11:36 — Filebrowser and WebDAV of `ekb` use the shared templates

- #657 is deployed: both services started without restarts and their addresses on `senaev.ru` answer. Not
  verified: a login.
- #658 is merged, its deploy is running.
- `downloads/converted-for-mobile` of `ekb` still has 57 files of Unmanic, 17 GB. The automatic cleanup
  skips this folder since #658. The owner has not decided yet what to do with the files.

## 2026-12-26 11:16 — Cleanup notifications go through cluster-helper

#656 is deployed: the services started and the logs have no failed mTLS calls. A test message from the
media-server-helper container of `ekb` was accepted (204), and the container has no Telegram variables.
Not verified: a message from `madrid`, and the notification of a real cleanup.

## 2026-12-26 10:54 — `madrid` is public; cleanup notifications of `ekb` were lost

- #651–#655 are deployed. All 10 media addresses in both domains answer with valid certificates. The owner
  confirmed that a torrent file and a search download work in the `madrid` chat, and that the sites show
  the files. Not verified: transcoding on the GPU, a scheduled n8n run with `CLUSTER_HELPER_URL`.
- Jellyfin of `madrid` had an open setup wizard, so #654 was deployed before the routes (#653).
- The cleanup of `ekb` now starts at 95% and goes down to 90% (#655, decided by the owner). The first run
  removed 10 files, 49.4 GB, and the disk went from 97% to 87.6%.
- The notification about that cleanup did not arrive: the request to Telegram timed out and was not
  repeated. A check on senaev-media showed that it cannot connect to `api.telegram.org` at all, over IPv4
  or IPv6, so retries alone do not help. The owner decided to send the notifications through
  cluster-helper and to take the Telegram secrets away from media-server-helper.

## 2026-12-26 10:02 — All services of `madrid` run

- #650 is deployed: Filebrowser and WebDAV of `madrid` started and are ready, the old Filebrowser still
  works. Not verified: a login and files in the new services, they had no public address.
- The deploy of #651 stopped before it changed the server, because #652 was already merged. The deploy of
  #652 includes both.
- The media domains on `senaev.com` and `senaev.ru` all have DNS records that point to the right server.

## 2026-12-26 09:55 — media-server-helper of `madrid` runs

- #649 is deployed: the service started and is ready. Not verified: a download in the `madrid` chat and
  its notifications.
- #650 is merged, its deploy is still running.
- Prowlarr configures the download clients last, one by one: it rejects a client that it cannot reach, so a
  media server that is down must not block the indexers or the other server.

## 2026-12-26 09:43 — Jellyfin and qBittorrent of `madrid` run

- #641 and #642 are deployed. The owner downloaded with the search and with a torrent file in the `ekb`
  chat; the logs show the qBittorrent event of each.
- The mTLS task (#645, #646) is deployed: the rendered chart has the same certificates and the logs have no
  failed mTLS calls. Not verified: the calls of cluster-helper to the other services with the new code.
- #647 and #648 are deployed: both services started on senaev-madrid without errors, and `ekb` still works.
  Not verified: transcoding on the GPU, a download in `madrid`.
- `renderGroupId` and `supplementalGroups` of Jellyfin were removed: the image adds its user to the group of
  the GPU device itself, so they had no effect.
- During the deploy of #647 the node rejected 12 pods of the old Jellyfin in 5 seconds
  (`UnexpectedAdmissionError`), then one started. Probable cause: the GPU plugin restarted at the same time.
  The failed pods are still listed in the cluster.

## 2026-12-26 08:39 — mTLS names are simplified; certificates stay in Helm

Decided by the owner in the chat, 2026-12-26. The project folder was created with this record; before,
the plan was only in the chat.

- The owner noticed that the address of an mTLS server always equals its mTLS name, so both can come from
  the name of the service in the code.
- The owner asked if the certificates can move to the code too. They stay in Helm: a service that requests
  its own certificate needs access to the Kubernetes API and could ask for the name of another service, the
  renewal by cert-manager would have to be written again, and Traefik, vmagent, Alertmanager, n8n and
  qBittorrent do not run our code. One Helm template removes the repetition.
- Order: after #641 and #642, before the `madrid` services.

## 2026-12-26 08:36 — Torrent outbox removed

#643 is merged and deployed. The owner did not want a queue with retries: when media-server-helper does not
answer, the file is dropped and the chat gets the error. The empty queue folder on hetzner is removed.
Not verified yet: sending a real torrent file.

## 2026-12-25 20:40 — `mediaWorkspaces` deployed, qBittorrent renamed

#640 is merged and deployed. The owner preferred to rename the running service over a temporary name field in
the values. The websites answered and Prowlarr updated its download client to the new host. Not verified yet:
a download and its events after the rename.
