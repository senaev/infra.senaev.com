import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import {
    describe, expect, it,
} from 'vitest';

import { type EventRepeat, toRecurrenceRule } from './eventRepeat';

const WEEKLY: EventRepeat = {
    every: 'week',
    interval: 1 as PositiveInteger,
    weekdays: [],
    until: null,
};

describe('toRecurrenceRule', () => {
    it.each([
        {
            name: 'every week forever',
            repeat: WEEKLY,
            timeZone: 'Europe/Madrid',
            rule: 'RRULE:FREQ=WEEKLY;INTERVAL=1',
        },
        {
            name: 'every second week on two days, to the end of a summer day in Madrid',
            repeat: {
                ...WEEKLY,
                interval: 2 as PositiveInteger,
                weekdays: [
                    'monday' as const,
                    'wednesday' as const,
                ],
                until: '2027-06-30',
            },
            timeZone: 'Europe/Madrid',
            rule: 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20270630T215959Z',
        },
        {
            name: 'to the end of a day west of UTC',
            repeat: {
                ...WEEKLY,
                until: '2027-01-31',
            },
            timeZone: 'America/New_York',
            rule: 'RRULE:FREQ=WEEKLY;INTERVAL=1;UNTIL=20270201T045959Z',
        },
        {
            name: 'to the end of the day before the clocks change, east of UTC',
            repeat: {
                ...WEEKLY,
                until: '2027-09-25',
            },
            timeZone: 'Pacific/Auckland',
            rule: 'RRULE:FREQ=WEEKLY;INTERVAL=1;UNTIL=20270925T115959Z',
        },
        {
            name: 'an all-day event to a day',
            repeat: {
                ...WEEKLY,
                every: 'year' as const,
                until: '2030-01-01',
            },
            timeZone: null,
            rule: 'RRULE:FREQ=YEARLY;INTERVAL=1;UNTIL=20300101',
        },
    ])('writes $name', ({
        repeat, timeZone, rule,
    }) => {
        const recurrenceRule = toRecurrenceRule(repeat, timeZone === null
            ? {
                type: 'allDay',
                firstDay: '2026-12-30',
                lastDay: '2026-12-30',
            }
            : {
                type: 'timed',
                start: '2026-12-30T10:50:00',
                end: '2026-12-30T11:20:00',
                timeZone,
            });

        expect(recurrenceRule).toBe(rule);
    });
});
