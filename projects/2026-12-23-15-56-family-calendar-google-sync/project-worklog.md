# Worklog

## 2026-12-28 11:22 — Google and Vault are set up

The owner created the calendar and the service account, shared the calendar and added both properties to
Vault. The service account got **Make changes and see all event details**, as the agent advised, so the
sharing does not change again in step 3. The code still asks Google for read-only access.

## 2026-12-23 15:56 — Project created, shared Google calendar chosen

Decided by the owner in the chat: one Google calendar shared with the family, where members can also
edit events; a project split into steps; the first pull request reads the secret from Vault, subscribes
to the calendar changes and logs them, to test the integration.

Chosen by the agent, to be approved with the pull request:

- The code is in cluster-helper, because it already serves public webhooks. A new service would need its
  own route, certificate and chart.
- The official client `@googleapis/calendar`, not our own requests with `jose`: it handles the login of
  the service account, the token refresh and the retries.
- Read-only access until the API is added.
- The logs have the event ID, the kind of the change and the times, without the title. The field mask of
  the request keeps the private fields out of the service.
- The two secrets have their own ExternalSecret. A missing property in `senaev-com-kv-secrets` would stop
  the sync of all secrets there.
- The sync token is only in memory, so changes made during a restart are not logged. The API of step 3
  does not need them.
- A new channel every day. Google closes one after 7 days by default and cannot renew it, and its
  documentation says that some notifications get lost.
