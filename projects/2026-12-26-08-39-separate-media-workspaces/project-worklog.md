# Worklog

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
