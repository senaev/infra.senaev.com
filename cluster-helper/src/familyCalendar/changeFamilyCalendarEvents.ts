import { CommandError, invalidArguments } from 'senaev-utils/src/commands/CommandError';
import { shiftDateString } from 'senaev-utils/src/types/Time/DateString/DateString';

import type {
    CalendarEvent, CalendarEventContent, GoogleCalendarApi,
} from './googleCalendarApi';
import {
    type FamilyCalendarEvent, type FamilyCalendarEventTime, toFamilyCalendarEvent,
} from './listFamilyCalendarEvents';

export type NewFamilyCalendarEvent = {
    title: string;
    /** `start` and `end` can also have no UTC offset. Then they are local times in `timeZone`. */
    time: FamilyCalendarEventTime;
    location: string | null;
    description: string | null;
};

/** `null` leaves the value unchanged, and an empty string clears it. */
export type FamilyCalendarEventChanges = {
    title: string | null;
    time: FamilyCalendarEventTime | null;
    location: string | null;
    description: string | null;
};

/** The fields of the other type are `null`, so that an update can make a timed event all-day and back. */
function toGoogleTime(time: FamilyCalendarEventTime): Pick<CalendarEventContent, 'start' | 'end'> {
    if (time.type === 'allDay') {
        return {
            start: {
                date: time.firstDay,
                dateTime: null,
                timeZone: null,
            },
            end: {
                // Google stores the day after the event as its end.
                date: shiftDateString(time.lastDay, 1),
                dateTime: null,
                timeZone: null,
            },
        };
    }

    return {
        start: {
            date: null,
            dateTime: time.start,
            timeZone: time.timeZone,
        },
        end: {
            date: null,
            dateTime: time.end,
            timeZone: time.timeZone,
        },
    };
}

function toGoogleContent({
    title, time, location, description,
}: FamilyCalendarEventChanges): CalendarEventContent {
    return {
        ...title !== null && { summary: title },
        ...time !== null && toGoogleTime(time),
        ...location !== null && { location },
        ...description !== null && { description },
    };
}

/** A single event or one occurrence. A series is refused: a change of it would also change the past occurrences. */
async function getChangeableEvent(api: Pick<GoogleCalendarApi, 'getEvent'>, id: string): Promise<CalendarEvent> {
    const event = await api.getEvent(id);

    if (event === null || event.status === 'cancelled') {
        throw new CommandError('not_found', 'The calendar has no event with this id');
    }

    if (event.recurrence?.length) {
        throw invalidArguments('This is the id of a whole repeating event. Only one occurrence can be changed, by its own id');
    }

    return event;
}

export async function createFamilyCalendarEvent(
    api: Pick<GoogleCalendarApi, 'createEvent' | 'getTimeZone'>,
    event: NewFamilyCalendarEvent
): Promise<FamilyCalendarEvent> {
    // Before the change: if this fails, nothing is created.
    const timeZone = await api.getTimeZone();
    const content = toGoogleContent(event);
    const created = await api.createEvent(content);

    return toFamilyCalendarEvent(created, timeZone);
}

export async function updateFamilyCalendarEvent(
    api: Pick<GoogleCalendarApi, 'getEvent' | 'getTimeZone' | 'updateEvent'>,
    { id, changes }: { id: string; changes: FamilyCalendarEventChanges }
): Promise<FamilyCalendarEvent> {
    const timeZone = await api.getTimeZone();

    await getChangeableEvent(api, id);

    const content = toGoogleContent(changes);
    const updated = await api.updateEvent(id, content);

    return toFamilyCalendarEvent(updated, timeZone);
}

/** Returns the event as it was, so that it can be created again. */
export async function deleteFamilyCalendarEvent(
    api: Pick<GoogleCalendarApi, 'deleteEvent' | 'getEvent' | 'getTimeZone'>,
    id: string
): Promise<FamilyCalendarEvent> {
    const timeZone = await api.getTimeZone();
    const event = await getChangeableEvent(api, id);
    const deleted = toFamilyCalendarEvent(event, timeZone);

    await api.deleteEvent(id);

    return deleted;
}
