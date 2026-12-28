import {
    beforeEach, describe, expect, it, vi,
} from 'vitest';

import {
    createFamilyCalendarEvent, deleteFamilyCalendarEvent, updateFamilyCalendarEvent,
} from './changeFamilyCalendarEvents';
import type { CalendarEvent, GoogleCalendarApi } from './googleCalendarApi';

const VISIT: CalendarEvent = {
    id: 'visit',
    summary: 'Visit',
    start: { dateTime: '2026-12-30T10:50:00+01:00' },
    end: { dateTime: '2026-12-30T11:20:00+01:00' },
};
const VISIT_TIME = {
    type: 'timed' as const,
    start: '2026-12-30T10:50:00+01:00',
    end: '2026-12-30T11:20:00+01:00',
    timeZone: 'Europe/Madrid',
};
const VISIT_TARGET = {
    id: 'visit',
    scope: 'occurrence' as const,
};
const SERIES: CalendarEvent = {
    ...VISIT,
    id: 'class',
    recurrence: ['RRULE:FREQ=WEEKLY'],
};
const OCCURRENCE: CalendarEvent = {
    ...VISIT,
    id: 'class_20270106',
    recurringEventId: 'class',
};
const NO_CHANGES = {
    title: null,
    time: null,
    location: null,
    description: null,
    recurrence: null,
};

const api = {
    getTimeZone: vi.fn<GoogleCalendarApi['getTimeZone']>(),
    getEvent: vi.fn<GoogleCalendarApi['getEvent']>(),
    createEvent: vi.fn<GoogleCalendarApi['createEvent']>(),
    updateEvent: vi.fn<GoogleCalendarApi['updateEvent']>(),
    deleteEvent: vi.fn<GoogleCalendarApi['deleteEvent']>(),
};

beforeEach(() => {
    api.getTimeZone.mockReset().mockResolvedValue('Europe/Madrid');
    api.getEvent.mockReset().mockResolvedValue(VISIT);
    api.createEvent.mockReset().mockResolvedValue(VISIT);
    api.updateEvent.mockReset().mockResolvedValue(VISIT);
    api.deleteEvent.mockReset().mockResolvedValue(undefined);
});

describe('createFamilyCalendarEvent', () => {
    it('creates a timed event and returns it', async () => {
        const event = await createFamilyCalendarEvent(api, {
            title: 'Visit',
            time: VISIT_TIME,
            location: 'Medical center',
            description: null,
            recurrence: [],
        });

        expect(api.createEvent).toHaveBeenCalledExactlyOnceWith({
            summary: 'Visit',
            start: {
                date: null,
                dateTime: '2026-12-30T10:50:00+01:00',
                timeZone: 'Europe/Madrid',
            },
            end: {
                date: null,
                dateTime: '2026-12-30T11:20:00+01:00',
                timeZone: 'Europe/Madrid',
            },
            location: 'Medical center',
            recurrence: [],
        });
        expect(event).toMatchObject({
            id: 'visit',
            time: VISIT_TIME,
            recurrence: [],
        });
    });

    it('returns the time in the zone of the calendar when the event has another one', async () => {
        api.createEvent.mockResolvedValue({
            ...VISIT,
            start: {
                dateTime: '2026-12-30T04:50:00-05:00',
                timeZone: 'America/New_York',
            },
            end: {
                dateTime: '2026-12-30T05:20:00-05:00',
                timeZone: 'America/New_York',
            },
        });

        const event = await createFamilyCalendarEvent(api, {
            title: 'Visit',
            time: {
                type: 'timed',
                start: '2026-12-30T04:50:00',
                end: '2026-12-30T05:20:00',
                timeZone: 'America/New_York',
            },
            location: null,
            description: null,
            recurrence: [],
        });

        expect(event.time).toEqual(VISIT_TIME);
    });

    it('creates a repeating event with its rules', async () => {
        api.createEvent.mockResolvedValue(SERIES);

        const event = await createFamilyCalendarEvent(api, {
            title: 'Class',
            time: VISIT_TIME,
            location: null,
            description: null,
            recurrence: ['RRULE:FREQ=WEEKLY'],
        });

        const request = expect.objectContaining({ recurrence: ['RRULE:FREQ=WEEKLY'] });

        expect(api.createEvent).toHaveBeenCalledExactlyOnceWith(request);
        expect(event.recurrence).toEqual(['RRULE:FREQ=WEEKLY']);
    });
});

describe('a series', () => {
    beforeEach(() => {
        api.getEvent.mockImplementation((id) => Promise.resolve(id === 'class' ? SERIES : OCCURRENCE));
        api.updateEvent.mockResolvedValue(SERIES);
    });

    it.each([
        'class',
        'class_20270106',
    ])('is updated and deleted by the id %s', async (id) => {
        const target = {
            id,
            scope: 'series' as const,
        };

        await updateFamilyCalendarEvent(api, {
            target,
            changes: {
                ...NO_CHANGES,
                title: 'New title',
            },
        });

        expect(api.updateEvent).toHaveBeenCalledExactlyOnceWith('class', { summary: 'New title' });

        const deleted = await deleteFamilyCalendarEvent(api, target);

        expect(api.deleteEvent).toHaveBeenCalledExactlyOnceWith('class');
        expect(deleted).toMatchObject({
            id: 'class',
            recurrence: ['RRULE:FREQ=WEEKLY'],
        });
    });

    it('is returned in its own time zone, so that it repeats at the same local time when created again', async () => {
        api.getEvent.mockResolvedValue({
            ...SERIES,
            start: {
                dateTime: '2026-12-30T10:50:00+01:00',
                timeZone: 'America/New_York',
            },
            end: {
                dateTime: '2026-12-30T11:20:00+01:00',
                timeZone: 'America/New_York',
            },
        });

        const deleted = await deleteFamilyCalendarEvent(api, {
            id: 'class',
            scope: 'series',
        });

        expect(deleted.time).toEqual({
            type: 'timed',
            start: '2026-12-30T04:50:00-05:00',
            end: '2026-12-30T05:20:00-05:00',
            timeZone: 'America/New_York',
        });
    });

    it('stays when one occurrence is deleted', async () => {
        await deleteFamilyCalendarEvent(api, {
            id: 'class_20270106',
            scope: 'occurrence',
        });

        expect(api.deleteEvent).toHaveBeenCalledExactlyOnceWith('class_20270106');
    });

    it('gets new rules', async () => {
        await updateFamilyCalendarEvent(api, {
            target: {
                id: 'class_20270106',
                scope: 'series',
            },
            changes: {
                ...NO_CHANGES,
                recurrence: ['RRULE:FREQ=DAILY'],
            },
        });

        expect(api.updateEvent).toHaveBeenCalledExactlyOnceWith('class', { recurrence: ['RRULE:FREQ=DAILY'] });
    });

    it('does not let one occurrence get its own rules', async () => {
        const update = updateFamilyCalendarEvent(api, {
            target: {
                id: 'class_20270106',
                scope: 'occurrence',
            },
            changes: {
                ...NO_CHANGES,
                recurrence: ['RRULE:FREQ=DAILY'],
            },
        });

        await expect(update).rejects.toMatchObject({ code: 'invalid_arguments' });
        expect(api.updateEvent).not.toHaveBeenCalled();
    });

    it('does not get a new time', async () => {
        const update = updateFamilyCalendarEvent(api, {
            target: {
                id: 'class',
                scope: 'series',
            },
            changes: {
                ...NO_CHANGES,
                time: VISIT_TIME,
            },
        });

        await expect(update).rejects.toMatchObject({ code: 'invalid_arguments' });
        expect(api.updateEvent).not.toHaveBeenCalled();
    });
});

describe('updateFamilyCalendarEvent', () => {
    it('sends only the changed fields, and an empty string to clear one', async () => {
        await updateFamilyCalendarEvent(api, {
            target: VISIT_TARGET,
            changes: {
                ...NO_CHANGES,
                title: 'New title',
                location: '',
            },
        });

        expect(api.updateEvent).toHaveBeenCalledExactlyOnceWith('visit', {
            summary: 'New title',
            location: '',
        });
    });

    it('makes a timed event all-day, with the day after as the end', async () => {
        await updateFamilyCalendarEvent(api, {
            target: VISIT_TARGET,
            changes: {
                ...NO_CHANGES,
                time: {
                    type: 'allDay',
                    firstDay: '2026-12-30',
                    lastDay: '2026-12-31',
                },
            },
        });

        expect(api.updateEvent).toHaveBeenCalledExactlyOnceWith('visit', {
            start: {
                date: '2026-12-30',
                dateTime: null,
                timeZone: null,
            },
            end: {
                date: '2027-01-01',
                dateTime: null,
                timeZone: null,
            },
        });
    });
});

describe('deleteFamilyCalendarEvent', () => {
    it('deletes the event and returns it as it was', async () => {
        const event = await deleteFamilyCalendarEvent(api, VISIT_TARGET);

        expect(api.deleteEvent).toHaveBeenCalledExactlyOnceWith('visit');
        expect(event).toMatchObject({
            title: 'Visit',
            time: VISIT_TIME,
        });
    });
});

describe.each([
    {
        name: 'an unknown event',
        event: null,
        scope: 'occurrence' as const,
        code: 'not_found',
    },
    {
        name: 'a deleted event',
        event: {
            ...VISIT,
            status: 'cancelled',
        },
        scope: 'occurrence' as const,
        code: 'not_found',
    },
    {
        name: 'a series without the scope for it',
        event: SERIES,
        scope: 'occurrence' as const,
        code: 'invalid_arguments',
    },
    {
        name: 'a single event with the scope of a series',
        event: VISIT,
        scope: 'series' as const,
        code: 'invalid_arguments',
    },
])('$name', ({
    event, scope, code,
}) => {
    it('is neither updated nor deleted', async () => {
        api.getEvent.mockResolvedValue(event);

        const target = {
            id: 'visit',
            scope,
        };
        const update = updateFamilyCalendarEvent(api, {
            target,
            changes: NO_CHANGES,
        });

        await expect(update).rejects.toMatchObject({ code });

        const deletion = deleteFamilyCalendarEvent(api, target);

        await expect(deletion).rejects.toMatchObject({ code });
        expect(api.updateEvent).not.toHaveBeenCalled();
        expect(api.deleteEvent).not.toHaveBeenCalled();
    });
});
