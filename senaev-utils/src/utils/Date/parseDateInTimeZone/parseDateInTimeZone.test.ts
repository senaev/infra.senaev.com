import {
    describe, expect, it,
} from 'vitest';

import { parseDateInTimeZone } from './parseDateInTimeZone';

describe('parseDateInTimeZone', () => {
    it.each([
        {
            name: 'a winter time',
            localTime: '2026-12-30T10:50:00',
            timeZone: 'Europe/Madrid',
            expected: '2026-12-30T09:50:00.000Z',
        },
        {
            name: 'the last second before the clocks skip an hour',
            localTime: '2027-03-28T01:59:59',
            timeZone: 'Europe/Madrid',
            expected: '2027-03-28T00:59:59.000Z',
        },
        {
            name: 'the first second after the skipped hour',
            localTime: '2027-03-28T03:00:00',
            timeZone: 'Europe/Madrid',
            expected: '2027-03-28T01:00:00.000Z',
        },
        {
            name: 'the first second after the skipped hour west of UTC',
            localTime: '2027-03-14T03:00:00',
            timeZone: 'America/New_York',
            expected: '2027-03-14T07:00:00.000Z',
        },
        {
            name: 'the end of the day before the clocks change, east of UTC',
            localTime: '2027-09-25T23:59:59',
            timeZone: 'Pacific/Auckland',
            expected: '2027-09-25T11:59:59.000Z',
        },
    ])('returns the moment of $name', ({
        localTime, timeZone, expected,
    }) => {
        const date = parseDateInTimeZone(localTime, timeZone);

        expect(date).toEqual(new Date(expected));
    });

    it.each([
        {
            localTime: '2027-03-28T02:00:00',
            timeZone: 'Europe/Madrid',
        },
        {
            localTime: '2027-03-28T02:59:59',
            timeZone: 'Europe/Madrid',
        },
        {
            localTime: '2027-03-14T02:30:00',
            timeZone: 'America/New_York',
        },
    ])('returns null for the skipped time $localTime in $timeZone', ({ localTime, timeZone }) => {
        const date = parseDateInTimeZone(localTime, timeZone);

        expect(date).toBeNull();
    });
});
