import {
    type DateString, dateStringToUtcDate, shiftDateString,
} from 'senaev-utils/src/types/Time/DateString/DateString';

import type { GoogleCalendarApi } from './googleCalendarApi';
import {
    type FamilyCalendarEvent, type FamilyCalendarEventTime, listFamilyCalendarEvents,
} from './listFamilyCalendarEvents';

const LOCAL_MINUTE_LENGTH = 'YYYY-MM-DDTHH:mm'.length;
const LOCAL_SECOND_LENGTH = 'YYYY-MM-DDTHH:mm:ss'.length;

type Days = {
    from: DateString;
    /** The last day, included. */
    to: DateString;
};

export type FamilyCalendarDaysQuery = Days & { query: string | null };

function isWithinDays(time: FamilyCalendarEventTime, { from, to }: Days): boolean {
    if (time.type === 'allDay') {
        return time.firstDay <= to && time.lastDay >= from;
    }

    // The times start with the local day and time. An event that ends at midnight is not an event of
    // the day that starts then.
    return time.start.slice(0, to.length) <= to && (time.start >= from || time.end.slice(0, LOCAL_SECOND_LENGTH) > `${from}T00:00:00`);
}

/** Cuts the exact times to the local time, `YYYY-MM-DDTHH:mm`. */
export function withLocalTime<T extends FamilyCalendarEvent>(event: T): T {
    const { time } = event;

    if (time.type === 'allDay') {
        return event;
    }

    return {
        ...event,
        time: {
            ...time,
            start: time.start.slice(0, LOCAL_MINUTE_LENGTH),
            end: time.end.slice(0, LOCAL_MINUTE_LENGTH),
        },
    };
}

/**
 * The simplified list to show to a person or an LLM: whole days in the time zone of the calendar, and
 * local times without a UTC offset. For calculations use `listFamilyCalendarEvents`, which is exact.
 */
export async function listFamilyCalendarEventsOfDays(
    api: Pick<GoogleCalendarApi, 'listEvents'>,
    {
        from, to, query,
    }: FamilyCalendarDaysQuery
): Promise<FamilyCalendarEvent[]> {
    // The time zone is known only from the answer. Ask for one more day on each side and select by
    // the local days.
    const dayBefore = shiftDateString(from, -1);
    const endOfDayAfter = shiftDateString(to, 2);
    const events = await listFamilyCalendarEvents(api, {
        from: dateStringToUtcDate(dayBefore),
        to: dateStringToUtcDate(endOfDayAfter),
        query,
    });

    return events
        .filter(({ time }) => isWithinDays(time, {
            from,
            to,
        }))
        .map((event) => withLocalTime(event));
}
