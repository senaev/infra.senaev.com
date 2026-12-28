import { type DateString, shiftDateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { formatDateInTimeZone } from 'senaev-utils/src/utils/Date/formatDateInTimeZone/formatDateInTimeZone';

import type { CalendarEvent, GoogleCalendarApi } from './googleCalendarApi';

export type FamilyCalendarEventTime =
    /**
     * `start` and `end` are exact, with the UTC offset of `timeZone`, for example
     * `2026-12-30T10:50:00+01:00`.
     */
    | { type: 'timed'; start: string; end: string; timeZone: string }
    /** `lastDay` is a day of the event. */
    | { type: 'allDay'; firstDay: DateString; lastDay: DateString };

export type FamilyCalendarEvent = {
    id: string;
    /** The repeating event that this one is an occurrence of. */
    seriesId: string | null;
    title: string;
    time: FamilyCalendarEventTime;
    location: string | null;
    description: string | null;
    /**
     * The rules of a repeating event (RFC 5545), for example `RRULE:FREQ=WEEKLY`. Empty for a single event
     * and for one occurrence of a series: Google gives the rules only with the series, see `seriesId`.
     */
    recurrence: string[];
    /** Opens the event in Google Calendar. */
    url: string | null;
};

export type FamilyCalendarEventsQuery = {
    from: Date;
    /** The first moment after the range. */
    to: Date;
    query: string | null;
};

function readEventTime({ start, end }: CalendarEvent, timeZone: string): FamilyCalendarEventTime {
    if (start?.date && end?.date) {
        return {
            type: 'allDay',
            firstDay: start.date,
            // Google stores the day after the event as its end.
            lastDay: shiftDateString(end.date, -1),
        };
    }

    if (start?.dateTime && end?.dateTime) {
        const startDate = new Date(start.dateTime);
        const endDate = new Date(end.dateTime);

        return {
            type: 'timed',
            // Google can answer with the offset of another time zone, for example of the one that the event was created in.
            start: formatDateInTimeZone(startDate, timeZone),
            end: formatDateInTimeZone(endDate, timeZone),
            timeZone,
        };
    }

    throw new Error('Google Calendar returned an event without a time');
}

export function toFamilyCalendarEvent(event: CalendarEvent, calendarTimeZone: string): FamilyCalendarEvent {
    if (!event.id) {
        throw new Error('Google Calendar returned an event without an id');
    }

    const recurrence = event.recurrence ?? [];
    // A series repeats at the local time of its own zone. In another zone it would move when only one of
    // them changes the clocks.
    const seriesTimeZone = recurrence.length > 0 ? event.start?.timeZone : null;

    return {
        id: event.id,
        seriesId: event.recurringEventId ?? null,
        title: event.summary ?? '',
        time: readEventTime(event, seriesTimeZone ?? calendarTimeZone),
        location: event.location ?? null,
        description: event.description ?? null,
        recurrence,
        url: event.htmlLink ?? null,
    };
}

/** The events that overlap the range, by start, in the time zone of the calendar. */
export async function listFamilyCalendarEvents(
    api: Pick<GoogleCalendarApi, 'listEvents'>,
    {
        from, to, query,
    }: FamilyCalendarEventsQuery
): Promise<FamilyCalendarEvent[]> {
    const { events, timeZone } = await api.listEvents({
        timeMin: from,
        timeMax: to,
        query,
    });

    return events.map((event) => toFamilyCalendarEvent(event, timeZone));
}
