# 2026-12-23 — Family calendar

- [x] One shared family calendar that our API and every family member can read and change.

## Goal

An event is created or deleted once, by the API or by hand, and the change appears for the whole
family. This project covers the synchronization and the API. There is no user interface of our own: the
members use their calendar apps.

## Context

- The calendar is one separate Google calendar, shared with each member. There is one copy of an
  event, so a deleted event is gone for everyone, with no invitations or cancellation emails.
- Google Calendar is the source of truth. The service keeps no copy of the events, because members
  also change them by hand.
- A member who uses Apple Calendar adds a Google account to the device. That account can use an
  existing iCloud address.
- cluster-helper signs in as a Google service account that the calendar is shared with. It already
  serves the public webhooks of `api.senaev.com`.

How a change reaches cluster-helper:

1. cluster-helper opens a notification channel (`events.watch`).
2. Google calls `POST https://api.senaev.com/family-calendar-webhook` after a change. The call does
   not say what changed.
3. cluster-helper asks for the changes since its last sync token (`events.list`).

Code: `cluster-helper/src/familyCalendar/`.

Other options that we rejected:

| Option | Why not |
| --- | --- |
| Own mail server that sends calendar invitations | The most work, and each mail app handles a cancellation in its own way |
| Google account that invites everyone | Each member has a separate copy. A service account cannot invite, so it needs an OAuth login of a real account |
| Secret iCal link | Read-only, and Google Calendar reportedly refreshes it only every 12–24 hours |

## Plan

Each step from 2 on is one pull request; step 3 is two, reading the events and then the tool, and step 4
is one for each part.

- [x] 1. The owner sets up Google and Vault, [see below](#setup).
- [x] 2. cluster-helper gets the secret from Vault, subscribes to the calendar and logs each change.
- [x] 3. Read-only MCP tool `family-calendar-list_events` at `https://mcp.senaev.com/family-calendar`. It
  lists each occurrence of the repeating events that members created.
- [x] 4. Tools to create, change and delete events, also repeating ones:
  - [x] 4.1. Internal functions for single events and one occurrence of a repeating event
    (`changeFamilyCalendarEvents.ts`), and the write scope in the code;
  - [x] 4.2. Internal functions to create a repeating event, and to change or delete a whole series;
  - [x] 4.3. MCP tool `family-calendar-create_event`;
  - [x] 4.4. MCP tools `family-calendar-update_event` and `family-calendar-delete_event`;
  - [x] 4.5. `family-calendar-update_event` also changes how an event repeats.
- [x] 5. ~~The user interface.~~ The owner decided on 2026-12-30 to skip it.

Not a pull request: the owner shares the calendar with the family members and tests it on their devices.

## Setup

1. In Google Calendar, create the calendar. Copy its **Calendar ID** from **Integrate calendar**.
2. In Google Cloud Console, create a project, enable the **Google Calendar API**, and create a service
   account without roles and a JSON key for it.
3. Share the calendar with the email of the service account: **Make changes and see all event details**.
   Steps 2 and 3 only read; step 4 of the plan needs the write access.
4. Add two properties to `senaev-com-kv` in Vault, next to the existing ones:
   - `FAMILY_CALENDAR_ID`: the Calendar ID;
   - `FAMILY_CALENDAR_SERVICE_ACCOUNT_KEY`: the whole content of the JSON key file.

Without them the new cluster-helper pod does not start, and the deployment fails.

## Verification

Of step 2, in the logs of cluster-helper:

1. After the start: `✅ Subscribed to the family calendar changes` and `📅 Family calendar read`.
2. Create, change and delete an event by hand. Each gives `📅 Family calendar event changed` with the
   event ID and `created or updated` or `deleted`.

The logs have no titles, places or guests, because they are private.

Of step 3: connect an MCP client to `https://mcp.senaev.com/family-calendar`, sign in with Google and ask
for the events of a week that has a timed, an all-day and a repeating event. The days and times match
Google Calendar, and cluster-helper logs `📅 Family calendar MCP message`.

Of step 4: with the MCP client, on temporary events that are deleted at the end:

1. Create a timed, an all-day and a repeating event. They appear in Google Calendar at the right times.
2. Change the timed event to all-day and back, one occurrence of the repeating event, and the title and
   the last day of the whole series. The changed occurrence keeps its own time, but gets the new title.
   Make a single event repeat.
3. Delete one occurrence, then the series. Delete the same event a second time: the answer is `not_found`.

## Result

- The family shares one Google calendar, and each member can change it in their own calendar app.
- An assistant can list, create, change and delete events, also repeating ones, with the
  `family-calendar-*` MCP tools.
- The morning message in the family chat lists the events of today and tomorrow with their details
  (`cluster-helper/src/dailyOverview/`).

## Limits of step 2

- Changes made while cluster-helper is down are not logged.
- Google can lose a notification. The next one, or the daily renewal of the channel, finds that change too.
