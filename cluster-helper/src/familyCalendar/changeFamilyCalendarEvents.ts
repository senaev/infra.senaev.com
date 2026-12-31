import { CommandError, invalidArguments } from 'senaev-utils/src/commands/CommandError';
import { shiftDateString } from 'senaev-utils/src/types/Time/DateString/DateString';

import type {
    CalendarEvent, CalendarEventContent, GoogleCalendarApi,
} from './googleCalendarApi';
import {
    type FamilyCalendarEvent, type FamilyCalendarEventTime, toFamilyCalendarEvent,
} from './listFamilyCalendarEvents';

/** `start` and `end` of the time can also have no UTC offset. Then they are local times in its `timeZone`. */
export type NewFamilyCalendarEvent = Pick<FamilyCalendarEvent, 'title' | 'time' | 'location' | 'description' | 'recurrence'>;

/**
 * `null` leaves the value unchanged, and an empty one clears it. A series cannot get a new time, and one
 * occurrence of it cannot get its own rules.
 */
export type FamilyCalendarEventChanges = {
    [Key in keyof NewFamilyCalendarEvent]: NewFamilyCalendarEvent[Key] | null;
};

export type FamilyCalendarEventTarget = {
    /** For a series, its own id or the id of any of its occurrences. */
    id: string;
    /** `occurrence` is also a single event. `series` is all the occurrences, also the past ones. */
    scope: 'occurrence' | 'series';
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
    title, time, location, description, recurrence,
}: FamilyCalendarEventChanges): CalendarEventContent {
    return {
        ...title !== null && { summary: title },
        ...time !== null && toGoogleTime(time),
        ...location !== null && { location },
        ...description !== null && { description },
        ...recurrence !== null && { recurrence },
    };
}

async function getExistingEvent(api: Pick<GoogleCalendarApi, 'getEvent'>, id: string): Promise<CalendarEvent> {
    const event = await api.getEvent(id);

    if (event === null || event.status === 'cancelled') {
        throw new CommandError('not_found', 'The calendar has no event with this id');
    }

    return event;
}

async function getTargetEvent(
    api: Pick<GoogleCalendarApi, 'getEvent'>,
    { id, scope }: FamilyCalendarEventTarget
): Promise<CalendarEvent & { id: string }> {
    const event = await getExistingEvent(api, id);
    const isSeries = Boolean(event.recurrence?.length);

    if (scope === 'occurrence') {
        if (isSeries) {
            throw invalidArguments('This is the id of a whole repeating event, not of one occurrence');
        }

        return {
            ...event,
            id,
        };
    }

    if (isSeries) {
        return {
            ...event,
            id,
        };
    }

    if (!event.recurringEventId) {
        throw invalidArguments('This event does not repeat, so it has no series');
    }

    const series = await getExistingEvent(api, event.recurringEventId);

    return {
        ...series,
        id: event.recurringEventId,
    };
}

/** The event that an update or a deletion with this target would change. */
export async function getFamilyCalendarEvent(
    api: Pick<GoogleCalendarApi, 'getEvent' | 'getTimeZone'>,
    target: FamilyCalendarEventTarget
): Promise<FamilyCalendarEvent> {
    const timeZone = await api.getTimeZone();
    const event = await getTargetEvent(api, target);

    return toFamilyCalendarEvent(event, timeZone);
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
    { target, changes }: { target: FamilyCalendarEventTarget; changes: FamilyCalendarEventChanges }
): Promise<FamilyCalendarEvent> {
    // The time of a series is the time of its first occurrence, so a new one would move the start of the series.
    if (target.scope === 'series' && changes.time !== null) {
        throw invalidArguments('The time of a whole series cannot be changed. Delete the series and create a new one');
    }

    const timeZone = await api.getTimeZone();
    const { id, recurringEventId } = await getTargetEvent(api, target);

    if (recurringEventId && changes.recurrence !== null) {
        throw invalidArguments('One occurrence cannot repeat by its own rules. Change the rules of the whole series');
    }

    const content = toGoogleContent(changes);
    const updated = await api.updateEvent(id, content);

    return toFamilyCalendarEvent(updated, timeZone);
}

/**
 * Returns the event as it was, so that it can be created again. For a series this is without the
 * changes of its single occurrences.
 */
export async function deleteFamilyCalendarEvent(
    api: Pick<GoogleCalendarApi, 'deleteEvent' | 'getEvent' | 'getTimeZone'>,
    target: FamilyCalendarEventTarget
): Promise<FamilyCalendarEvent> {
    const timeZone = await api.getTimeZone();
    const event = await getTargetEvent(api, target);
    const deleted = toFamilyCalendarEvent(event, timeZone);

    await api.deleteEvent(event.id);

    return deleted;
}
