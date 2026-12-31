# Media workspaces

- [x] Two separate media servers, `ekb` and `madrid`, run from the same templates, each with its own Telegram chat

## Goal

Add a second media server without breaking the first one, and leave no old code at the end. The design
follows the LLM workspaces: one entry in `mediaWorkspaces` of `provisioning/helm/senaev-com/values.yaml`
for each server.

## Context

| Workspace | Node | Domain |
|---|---|---|
| `ekb`, the existing server | senaev-media | `senaev.ru` |
| `madrid`, the new server | senaev-madrid | `senaev.com` |

Rules agreed with the owner:

- Resource names are always `<workspace>-<service>`; there are no name fields in the values.
- `madrid` takes over all the media addresses on `senaev.com`.
- `madrid` uses the same Vault keys as `ekb`, and has its own WebDAV, cleanup thresholds and disk.
- Shared by both: Prowlarr with Byparr, cluster-helper and the Intel GPU plugin.
- The root disk of senaev-madrid and the folders of the agents on it stay untouched.

## Plan

- [x] Remove Unmanic ([#639](https://github.com/senaev/infra.senaev.com/pull/639/changes)).
- [x] Create the disk of `madrid`, mounted at `/mnt/media`.
- [x] Add the list `mediaWorkspaces` and rename qBittorrent to `ekb-qbittorrent`
  ([#640](https://github.com/senaev/infra.senaev.com/pull/640/changes)).
- [x] Remove the torrent outbox ([#643](https://github.com/senaev/infra.senaev.com/pull/643/changes)).
- [x] Give each workspace its own media-server-helper
  ([#641](https://github.com/senaev/infra.senaev.com/pull/641/changes)).
- [x] Send a download to the qBittorrent of the workspace of the chat
  ([#642](https://github.com/senaev/infra.senaev.com/pull/642/changes)).
- [x] **Simplify the mTLS names**, see [below](#simplify-the-mtls-names). Before the `madrid` services,
  which need the same names and certificates.
- [x] Add the templates of a media workspace and the `madrid` services:
  - [x] Jellyfin ([#647](https://github.com/senaev/infra.senaev.com/pull/647/changes)).
  - [x] qBittorrent ([#648](https://github.com/senaev/infra.senaev.com/pull/648/changes)).
  - [x] media-server-helper ([#649](https://github.com/senaev/infra.senaev.com/pull/649/changes)).
  - [x] Filebrowser and WebDAV ([#650](https://github.com/senaev/infra.senaev.com/pull/650/changes)).
- [x] Connect `madrid` to Prowlarr and to its Telegram chat: each workspace gets its own download client
  in Prowlarr, and cluster-helper already knows the chat
  ([#652](https://github.com/senaev/infra.senaev.com/pull/652/changes)).
- [x] Complete the first setup of Jellyfin automatically, so that no visitor can create the administrator
  ([#654](https://github.com/senaev/infra.senaev.com/pull/654/changes)).
- [x] Switch the media routes on `senaev.com` to `madrid`
  ([#653](https://github.com/senaev/infra.senaev.com/pull/653/changes)).
- [x] Send the cleanup notifications through cluster-helper, because `ekb` cannot reach Telegram.
  media-server-helper gets no Telegram secrets; the chat comes from its client certificate
  ([#656](https://github.com/senaev/infra.senaev.com/pull/656/changes)).
- [x] Move the `ekb` services to the same templates:
  - [x] Filebrowser and WebDAV. Only one process can open the database of Filebrowser, so the
    new one starts only after the old one stops
    ([#657](https://github.com/senaev/infra.senaev.com/pull/657/changes)).
  - [x] media-server-helper. It no longer cleans `downloads/converted-for-mobile`, the folder of Unmanic
    ([#658](https://github.com/senaev/infra.senaev.com/pull/658/changes)).
  - [x] Jellyfin. Two processes must not use its SQLite files at the same time, and the new Deployment has
    another name. A pod anti-affinity rule keeps the new pod waiting until the old one is gone
    ([#659](https://github.com/senaev/infra.senaev.com/pull/659/changes)).
  - [x] qBittorrent. Its Deployment already has the final name, so it is updated in place
    ([#660](https://github.com/senaev/infra.senaev.com/pull/660/changes)).
- [x] Remove what is left of the old layout: unused values, constants and alerts.

### Simplify the mTLS names

The address of each of our mTLS servers is always `https://<mTLS name>:8443`, and the mTLS name is always
`<service>.<namespace>.svc.cluster.local`. Before this task the names and the addresses were declared
separately.

- [x] **Names and addresses in the code** ([#645](https://github.com/senaev/infra.senaev.com/pull/645/changes)). Add `getMtlsName({ service, namespace })` and
  `getMtlsUrl(mtlsName)` to `senaev-utils/src/utils/mtls/`.
  - Build the constants of `MTLS_CLIENTS.ts` with `getMtlsName`, and remove the unused `QBITTORRENT`.
  - Replace the address constants of cluster-helper (`mtlsServiceUrls.ts`), obsidian-sync,
    vpn-subscription and nextjs-app with `getMtlsUrl`.
  - Remove `qbittorrentMtlsName` and `mediaServerHelperUrl` from `MEDIA_WORKSPACES`: the code gets both
    from the name of the workspace.
  - The allowlists of callers stay explicit.
- [x] **Certificates in Helm** ([#646](https://github.com/senaev/infra.senaev.com/pull/646/changes)). Replace the repeated `Certificate` blocks of
  `provisioning/helm/senaev-com/templates/internal-mtls.yaml` with one template that takes the service
  name and the usages.

Limits:

- Traefik, vmagent, Alertmanager, n8n and qBittorrent are only callers. Their name is an identity, not
  an address, so the address needs a separate function.
- The n8n workflows and `tg-notify.sh` cannot call our code. They get the address of cluster-helper from
  `CLUSTER_HELPER_URL`, which Helm sets.
- The Alertmanager config keeps the full address: it is a value of a third-party chart, which does not
  render templates in it.
- The change of senaev-utils rebuilds and restarts every service that uses it from the repository.

## Verification

- A torrent file and a download from the search, sent to the chat of each workspace, reach only the
  server of that workspace, and its events come back to the same chat.
- The media addresses on `senaev.ru` open `ekb`, those on `senaev.com` open `madrid`.
- After the mTLS task: the rendered chart has the same certificates as before, and the logs of the
  services have no failed mTLS calls.

## Result

Both media servers run from the same templates, and nothing of the old layout is left. The owner checked
the services and confirmed that everything works. There are no open points.
