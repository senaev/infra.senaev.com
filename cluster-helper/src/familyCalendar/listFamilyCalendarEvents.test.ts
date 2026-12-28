import {
    beforeEach, describe, expect, it, vi,
} from 'vitest';

import type { CalendarEventDetails, GoogleCalendarApi } from './googleCalendarApi';
import { listFamilyCalendarEvents } from './listFamilyCalendarEvents';

const listEvents = vi.fn<GoogleCalendarApi['listEvents']>();

function timed(start: string, end: string): Pick<CalendarEventDetails, 'start' | 'end'> {
    return {
        start: { dateTime: `${start}+01:00` },
        end: { dateTime: `${end}+01:00` },
    };
}

function allDay(start: string, end: string): Pick<CalendarEventDetails, 'start' | 'end'> {
    return {
        start: { date: start },
        end: { date: end },
    };
}

function mockEvents(events: CalendarEventDetails[]): void {
    listEvents.mockResolvedValue({
        events,
        timeZone: 'Europe/Madrid',
    });
}

beforeEach(() => {
    listEvents.mockReset();
});

describe('listFamilyCalendarEvents', () => {
    it('returns the timed and the all-day events', async () => {
        mockEvents([
            {
                ...allDay('2026-12-29', '2026-12-31'),
                id: 'camp',
                summary: 'Camp',
            },
            {
                ...timed('2026-12-30T10:50:00', '2026-12-30T11:20:00'),
                id: 'visit_20261230',
                recurringEventId: 'visit',
                summary: 'Visit',
                location: 'Medical center',
                description: 'Bring the card',
                htmlLink: 'https://calendar.google.com/event',
            },
        ]);

        const events = await listFamilyCalendarEvents({ listEvents }, {
            from: '2026-12-30',
            to: '2026-12-30',
            query: 'v',
        });

        expect(listEvents).toHaveBeenCalledWith({
            timeMin: new Date('2026-12-29T00:00:00Z'),
            timeMax: new Date('2027-01-01T00:00:00Z'),
            query: 'v',
        });
        expect(events).toEqual([
            {
                id: 'camp',
                seriesId: null,
                title: 'Camp',
                time: {
                    type: 'allDay',
                    firstDay: '2026-12-29',
                    lastDay: '2026-12-30',
                },
                location: null,
                description: null,
                url: null,
            },
            {
                id: 'visit_20261230',
                seriesId: 'visit',
                title: 'Visit',
                time: {
                    type: 'timed',
                    start: '2026-12-30T10:50',
                    end: '2026-12-30T11:20',
                    timeZone: 'Europe/Madrid',
                },
                location: 'Medical center',
                description: 'Bring the card',
                url: 'https://calendar.google.com/event',
            },
        ]);
    });

    it('leaves out the events of the days around the range', async () => {
        mockEvents([
            {
                ...allDay('2026-12-29', '2026-12-30'),
                id: 'all day before',
            },
            {
                ...timed('2026-12-29T22:00:00', '2026-12-30T00:00:00'),
                id: 'until midnight',
            },
            {
                ...timed('2026-12-29T23:00:00', '2026-12-30T00:00:30'),
                id: 'over midnight',
            },
            {
                ...timed('2026-12-30T00:00:00', '2026-12-30T00:00:00'),
                id: 'at midnight without a duration',
            },
            {
                ...timed('2026-12-30T23:59:00', '2026-12-31T01:00:00'),
                id: 'last minute',
            },
            {
                ...timed('2026-12-31T00:00:00', '2026-12-31T01:00:00'),
                id: 'next midnight',
            },
            {
                ...allDay('2026-12-31', '2027-01-01'),
                id: 'all day after',
            },
        ]);

        const events = await listFamilyCalendarEvents({ listEvents }, {
            from: '2026-12-30',
            to: '2026-12-30',
            query: null,
        });

        expect(events).toMatchObject([
            { id: 'over midnight' },
            { id: 'at midnight without a duration' },
            { id: 'last minute' },
        ]);
    });
});
