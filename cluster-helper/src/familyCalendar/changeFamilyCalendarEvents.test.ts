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
const NO_CHANGES = {
    title: null,
    time: null,
    location: null,
    description: null,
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
        });
        expect(event).toMatchObject({
            id: 'visit',
            time: VISIT_TIME,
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
        });

        expect(event.time).toEqual(VISIT_TIME);
    });
});

describe('updateFamilyCalendarEvent', () => {
    it('sends only the changed fields, and an empty string to clear one', async () => {
        await updateFamilyCalendarEvent(api, {
            id: 'visit',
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
            id: 'visit',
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
        const event = await deleteFamilyCalendarEvent(api, 'visit');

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
        code: 'not_found',
    },
    {
        name: 'a deleted event',
        event: {
            ...VISIT,
            status: 'cancelled',
        },
        code: 'not_found',
    },
    {
        name: 'a whole series',
        event: {
            ...VISIT,
            recurrence: ['RRULE:FREQ=WEEKLY'],
        },
        code: 'invalid_arguments',
    },
])('$name', ({ event, code }) => {
    it('is neither updated nor deleted', async () => {
        api.getEvent.mockResolvedValue(event);

        const update = updateFamilyCalendarEvent(api, {
            id: 'visit',
            changes: NO_CHANGES,
        });

        await expect(update).rejects.toMatchObject({ code });

        const deletion = deleteFamilyCalendarEvent(api, 'visit');

        await expect(deletion).rejects.toMatchObject({ code });
        expect(api.updateEvent).not.toHaveBeenCalled();
        expect(api.deleteEvent).not.toHaveBeenCalled();
    });
});
