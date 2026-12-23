# 2026-12-23 — Family calendar

- [ ] One shared family calendar that our API and every family member can read and change.

## Goal

An event is created or deleted once, by the API or by hand, and the change appears for the whole
family. This project covers the synchronization and the API. The user interface comes later.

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

Each step from 2 on is one pull request.

- [ ] 1. The owner sets up Google and Vault, [see below](#setup). **Before the merge of step 2.**
- [ ] 2. cluster-helper gets the secret from Vault, subscribes to the calendar and logs each change.
- [ ] 3. API: create, change, delete and list events. It needs write access: the calendar is shared again
  with **Make changes to events**, and the scope in the code changes.
- [ ] 4. The user interface. To be decided by the owner.

Not a pull request: the owner shares the calendar with the family members and tests it on their devices.

## Setup

1. In Google Calendar, create the calendar. Copy its **Calendar ID** from **Integrate calendar**.
2. In Google Cloud Console, create a project, enable the **Google Calendar API**, and create a service
   account without roles and a JSON key for it.
3. Share the calendar with the email of the service account: **See all event details**.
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

## Limits of step 2

- Changes made while cluster-helper is down are not logged.
- Google can lose a notification. The next one, or the daily renewal of the channel, finds that change too.
