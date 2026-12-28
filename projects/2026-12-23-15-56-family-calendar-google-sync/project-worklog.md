# Worklog

## 2026-12-28 22:45 — The design of the write tools

Decided by the owner in the chat:

- MCP tools create, change and delete events.
- The first version of the tools supports repeating events. The owner first wanted them later, and then
  changed the decision.
- The confirmation of the MCP client is enough. There is no approval in Telegram.
- One event type for all the functions, with `recurrence` that is empty for an event that does not repeat.
- The rules of a series can be changed.

Chosen by the agent, to be approved with the pull requests:

- The internal functions take the rules of a repeating event as Google stores them (RFC 5545). The MCP
  tool will have a simpler form and convert it.
- One occurrence or the whole series is an explicit choice, so that a wrong ID cannot delete a series.
- The time of a series cannot be changed: delete the series and create a new one.

Not answered by the Google documentation, to be tested on a temporary event after the deployment: an
update from timed to all-day and back, the deletion of an already deleted event, and what happens to the
separately changed occurrences when the series gets new rules.

## 2026-12-28 21:45 — The events go into the morning Telegram message

Asked by the owner: the daily overview in the family chat also lists the events of today and tomorrow.
Chosen by the agent, to be approved with the pull request:

- A row has only the time and the title, no place or description.
- When Google fails, the message is still sent and says that the calendar did not load.
- cluster-helper no longer logs the text of the message, because the titles are private.

## 2026-12-28 14:26 — The first API is one read-only MCP tool

Decided by the owner in the chat, after the agent showed a design with list, create, update and delete:

- The first version only queries events, and the path is `/family-calendar`.
- No creation of repeating events. The existing ones are listed.
- The MCP tool can stay simple, with whole days and local times, but the internal function
  (`listFamilyCalendarEvents`) is exact: it takes moments and returns times with the UTC offset.

Chosen by the agent, to be approved with the pull request:

- The tool takes days, not times, and answers in the time zone from the settings of the calendar, which
  Google returns with the events. The owner pointed out that it does not belong in a constant. A member
  can see another time in their own Google Calendar, because its display time zone is a separate setting.
- `lastDay` of an all-day event is included, while Google stores the day after.
- The client gets no text of a Google error, and the log gets only its message.

## 2026-12-28 12:02 — Step 2 works in production

#604 was deployed at 11:49 UTC. The owner created, changed and deleted events, and Google notified
cluster-helper of them. The Datadog logs of cluster-helper, without the event IDs:

```
11:52:25 📅 Family calendar event changed  change="created or updated" updated=11:52:24.132
11:57:12 📅 Family calendar event changed  change="created or updated" updated=11:57:03.136
11:59:27 📅 Family calendar event changed  change="deleted"
```

A change arrived 1–9 seconds after it was made.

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
