# Worklog

## 2026-12-30 18:10 — The project is complete

Decided by the owner in the chat: there will be no user interface of our own.

The agent asked the owner about three open checks: the new layout of the morning message, the events
against Google Calendar, and the calendar in the Apple Calendar of a family member. The owner confirmed
that everything works as expected. The agent did not see these three itself.

The morning message has had the new layout since #689. The first one was sent on 2026-12-30 at 04:00:09,
without errors in the logs of cluster-helper. Decided by the owner on 2026-12-29:

- The emoji is at the start of a row, and tomorrow has the same emojis as today. Milestones come first.
- An event shows its time, title, place and description. A long description is collapsed, never cut.

## 2026-12-28 23:51 — The write tools work in production

Tested by the agent with Claude Code on the real calendar, after the deployment of #686. The test events
were in 2027 and 2028, and all of them are deleted. The results are read from the answers of the tools,
not from the Google Calendar website. cluster-helper logged no errors.

Worked as expected:

- Timed, all-day, several-day and over-midnight events; timed to all-day and back, also for one
  occurrence.
- Repeating every day, second week, month and year. The time stays the same when the clocks change. A
  monthly event on the 31st skips the shorter months.
- One occurrence changed, moved after the last day of the series, and deleted. A deleted occurrence stays
  deleted when the last day of the series changes.
- The title, place, description and rule of a series; a single event made to repeat.
- Wrong arguments and a wrong scope are refused. A deleted or unknown event gives `not_found`.

What Google does with the occurrences that were changed separately:

- A field that is changed for the series also replaces the own value of these occurrences: a new title of
  the series replaced the own title of one occurrence. The other fields keep their own values.
- After a new rule, a changed occurrence stays only if the rule still includes its original day. If not,
  it is removed, also when it was moved to another day.

Found: an event that starts in the hour that the clocks skip in spring (02:30 to 03:30 on 2028-03-26) was
accepted and saved as 03:30 to 03:30, so it had no length.

Fixed in #688, deployed and tested in the same way on 2026-12-29 at 00:09:

- A time that the clocks skip is refused, for a new event and for a change.
- The description of `family-calendar-update_event` tells the assistant to name the separately changed
  occurrences and ask before it changes the series. Claude Code did so and changed nothing before the
  answer. The server does not enforce it.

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
