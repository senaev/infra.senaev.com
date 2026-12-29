import {
    describe, expect, it, vi,
} from 'vitest';

import type { GoogleCalendarApi } from './googleCalendarApi';
import { listFamilyCalendarEvents } from './listFamilyCalendarEvents';

describe('listFamilyCalendarEvents', () => {
    it('returns the timed and the all-day events of the exact range', async () => {
        const listEvents = vi.fn<GoogleCalendarApi['listEvents']>().mockResolvedValue({
            events: [
                {
                    id: 'camp',
                    summary: 'Camp',
                    start: { date: '2026-12-29' },
                    end: { date: '2026-12-31' },
                },
                {
                    id: 'visit_20261230',
                    recurringEventId: 'visit',
                    summary: 'Visit',
                    start: { dateTime: '2026-12-30T10:50:00+01:00' },
                    end: { dateTime: '2026-12-30T11:20:00+01:00' },
                    location: 'Medical center',
                    description: 'Bring the card',
                    htmlLink: 'https://calendar.google.com/event',
                },
            ],
            timeZone: 'Europe/Madrid',
        });
        const from = new Date('2026-12-30T09:15:30Z');
        const to = new Date('2026-12-30T12:00:00Z');

        const events = await listFamilyCalendarEvents({ listEvents }, {
            from,
            to,
            query: 'v',
        });

        expect(listEvents).toHaveBeenCalledWith({
            timeMin: from,
            timeMax: to,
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
                recurrence: [],
                url: null,
            },
            {
                id: 'visit_20261230',
                seriesId: 'visit',
                title: 'Visit',
                time: {
                    type: 'timed',
                    start: '2026-12-30T10:50:00+01:00',
                    end: '2026-12-30T11:20:00+01:00',
                    timeZone: 'Europe/Madrid',
                },
                location: 'Medical center',
                description: 'Bring the card',
                recurrence: [],
                url: 'https://calendar.google.com/event',
            },
        ]);
    });
});
