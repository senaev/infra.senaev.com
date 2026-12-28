import { MILLISECONDS_IN_DAY } from 'senaev-utils/src/types/Time/const';
import {
    type DateString, dateStringToUtcDate, utcDateToDateString,
} from 'senaev-utils/src/types/Time/DateString/DateString';

import type { CalendarEventDetails, GoogleCalendarApi } from './googleCalendarApi';

export const FAMILY_CALENDAR_TIME_ZONE = 'Europe/Madrid';

const LOCAL_MINUTE_LENGTH = 'YYYY-MM-DDTHH:mm'.length;
const LOCAL_SECOND_LENGTH = 'YYYY-MM-DDTHH:mm:ss'.length;

export type FamilyCalendarEventTime =
    /** `start` and `end` are the local time in `timeZone`, `YYYY-MM-DDTHH:mm`. */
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
    from: DateString;
    /** The last day, included. */
    to: DateString;
    query: string | null;
};

function shiftDay(day: DateString, days: number): Date {
    return new Date(dateStringToUtcDate(day).getTime() + days * MILLISECONDS_IN_DAY);
}

function readEventTime({ start, end }: CalendarEventDetails): FamilyCalendarEventTime {
    if (start?.date && end?.date) {
        // Google stores the day after the event as its end.
        const lastDate = shiftDay(end.date, -1);

        return {
            type: 'allDay',
            firstDay: start.date,
            lastDay: utcDateToDateString(lastDate),
        };
    }

    if (start?.dateTime && end?.dateTime) {
        return {
            type: 'timed',
            start: start.dateTime.slice(0, LOCAL_MINUTE_LENGTH),
            end: end.dateTime.slice(0, LOCAL_MINUTE_LENGTH),
            timeZone: FAMILY_CALENDAR_TIME_ZONE,
        };
    }

    throw new Error('Google Calendar returned an event without a time');
}

function toFamilyCalendarEvent(event: CalendarEventDetails): FamilyCalendarEvent {
    if (!event.id) {
        throw new Error('Google Calendar returned an event without an id');
    }

    return {
        id: event.id,
        seriesId: event.recurringEventId ?? null,
        title: event.summary ?? '',
        time: readEventTime(event),
        location: event.location ?? null,
        description: event.description ?? null,
        url: event.htmlLink ?? null,
    };
}

/** Compares the local days and times as strings. The end of an all-day event is the day after it. */
function isWithinDays({ start, end }: CalendarEventDetails, { from, to }: Pick<FamilyCalendarEventsQuery, 'from' | 'to'>): boolean {
    const localStart = start?.dateTime ?? start?.date ?? '';
    const localEnd = (end?.dateTime ?? end?.date ?? '').slice(0, LOCAL_SECOND_LENGTH);

    // An event that ends at midnight is not an event of the day that starts then.
    return localStart.slice(0, to.length) <= to && (localStart >= from || localEnd > `${from}T00:00:00`);
}

/** The events of the days from `from` to `to` in `FAMILY_CALENDAR_TIME_ZONE`, by start. */
export async function listFamilyCalendarEvents(
    api: Pick<GoogleCalendarApi, 'listEvents'>,
    {
        from, to, query,
    }: FamilyCalendarEventsQuery
): Promise<FamilyCalendarEvent[]> {
    // Google takes the range in UTC. Ask for one more day on each side and select by the local days.
    const events = await api.listEvents({
        timeMin: shiftDay(from, -1),
        timeMax: shiftDay(to, 2),
        timeZone: FAMILY_CALENDAR_TIME_ZONE,
        query,
    });

    return events
        .filter((event) => isWithinDays(event, {
            from,
            to,
        }))
        .map((event) => toFamilyCalendarEvent(event));
}
