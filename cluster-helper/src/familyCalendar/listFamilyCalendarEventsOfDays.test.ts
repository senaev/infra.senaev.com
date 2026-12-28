import {
    describe, expect, it, vi,
} from 'vitest';

import type { CalendarEventDetails, GoogleCalendarApi } from './googleCalendarApi';
import { listFamilyCalendarEventsOfDays } from './listFamilyCalendarEventsOfDays';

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

describe('listFamilyCalendarEventsOfDays', () => {
    it('returns only the events of the days, with local times', async () => {
        const listEvents = vi.fn<GoogleCalendarApi['listEvents']>().mockResolvedValue({
            events: [
                {
                    ...allDay('2026-12-29', '2026-12-30'),
                    id: 'all day before',
                },
                {
                    ...allDay('2026-12-29', '2026-12-31'),
                    id: 'all day until the day',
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
            ],
            timeZone: 'Europe/Madrid',
        });

        const events = await listFamilyCalendarEventsOfDays({ listEvents }, {
            from: '2026-12-30',
            to: '2026-12-30',
            query: 'v',
        });

        expect(listEvents).toHaveBeenCalledWith({
            timeMin: new Date('2026-12-29T00:00:00Z'),
            timeMax: new Date('2027-01-01T00:00:00Z'),
            query: 'v',
        });
        expect(events).toMatchObject([
            { id: 'all day until the day' },
            { id: 'over midnight' },
            { id: 'at midnight without a duration' },
            {
                id: 'last minute',
                time: {
                    type: 'timed',
                    start: '2026-12-30T23:59',
                    end: '2026-12-31T01:00',
                    timeZone: 'Europe/Madrid',
                },
            },
        ]);
    });
});
