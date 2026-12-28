import { type DateString, shiftDateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { formatDateInTimeZone } from 'senaev-utils/src/utils/Date/formatDateInTimeZone/formatDateInTimeZone';

import type { CalendarEventDetails, GoogleCalendarApi } from './googleCalendarApi';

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
    /** Opens the event in Google Calendar. */
    url: string | null;
};

export type FamilyCalendarEventsQuery = {
    from: Date;
    /** The first moment after the range. */
    to: Date;
    query: string | null;
};

function readEventTime({ start, end }: CalendarEventDetails, timeZone: string): FamilyCalendarEventTime {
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

export function toFamilyCalendarEvent(event: CalendarEventDetails, timeZone: string): FamilyCalendarEvent {
    if (!event.id) {
        throw new Error('Google Calendar returned an event without an id');
    }

    return {
        id: event.id,
        seriesId: event.recurringEventId ?? null,
        title: event.summary ?? '',
        time: readEventTime(event, timeZone),
        location: event.location ?? null,
        description: event.description ?? null,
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
