import {
    beforeEach, describe, expect, it, vi,
} from 'vitest';

import type { CalendarEventDetails, GoogleCalendarApi } from './googleCalendarApi';
import { listFamilyCalendarEvents } from './listFamilyCalendarEvents';

const listEvents = vi.fn<GoogleCalendarApi['listEvents']>();

function timedEvent(id: string, start: string, end: string): CalendarEventDetails {
    return {
        id,
        start: { dateTime: `${start}:00+01:00` },
        end: { dateTime: `${end}:00+01:00` },
    };
}

function allDayEvent(id: string, start: string, end: string): CalendarEventDetails {
    return {
        id,
        start: { date: start },
        end: { date: end },
    };
}

beforeEach(() => {
    listEvents.mockReset();
});

describe('listFamilyCalendarEvents', () => {
    it('returns the timed and the all-day events', async () => {
        listEvents.mockResolvedValue([
            {
                ...allDayEvent('camp', '2026-12-29', '2026-12-31'),
                summary: 'Camp',
            },
            {
                ...timedEvent('visit_20261230', '2026-12-30T10:50', '2026-12-30T11:20'),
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
            timeZone: 'Europe/Madrid',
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
        listEvents.mockResolvedValue([
            allDayEvent('all day before', '2026-12-29', '2026-12-30'),
            timedEvent('until midnight', '2026-12-29T22:00', '2026-12-30T00:00'),
            timedEvent('over midnight', '2026-12-29T23:00', '2026-12-30T01:00'),
            timedEvent('at midnight without a duration', '2026-12-30T00:00', '2026-12-30T00:00'),
            timedEvent('last minute', '2026-12-30T23:59', '2026-12-31T01:00'),
            timedEvent('next midnight', '2026-12-31T00:00', '2026-12-31T01:00'),
            allDayEvent('all day after', '2026-12-31', '2027-01-01'),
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
