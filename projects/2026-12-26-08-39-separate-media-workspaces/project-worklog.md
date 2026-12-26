# Worklog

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
