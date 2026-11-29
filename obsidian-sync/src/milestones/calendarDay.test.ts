import {
    describe, expect, it,
} from 'vitest';

import {
    addDays, formatIsoCalendarDay, parseIsoCalendarDay, todayInTimeZone,
} from './calendarDay';

describe('parseIsoCalendarDay', () => {
    it('parses a real day', () => {
        const isoCalendarDay = parseIsoCalendarDay('2026-09-30');

        expect(isoCalendarDay).toEqual({
            year: 2026,
            month: 9,
            date: 30,
        });
    });

    it('accepts 29 February only in a leap year', () => {
        const isoCalendarDay2 = parseIsoCalendarDay('2028-02-29');

        expect(isoCalendarDay2).not.toBeNull();
        const isoCalendarDay = parseIsoCalendarDay('2026-02-29');

        expect(isoCalendarDay).toBeNull();
    });

    for (const value of [
        '2026-02-30',
        '2026-13-01',
        '2026-9-30',
        '2026-09-30T00:00',
        'today',
        '',
    ]) {
        it(`rejects ${JSON.stringify(value)}`, () => {
            const isoCalendarDay = parseIsoCalendarDay(value);

            expect(isoCalendarDay).toBeNull();
        });
    }
});

describe('addDays', () => {
    it('crosses month and year ends', () => {
        const newYearsEve = parseIsoCalendarDay('2026-12-31');
        const newYearsDay = newYearsEve && addDays(newYearsEve, 1);

        expect(newYearsDay && formatIsoCalendarDay(newYearsDay)).toBe('2027-01-01');
    });

    it('keeps years below 100 as they are', () => {
        const addDaysResult = addDays({
            year: 1,
            month: 12,
            date: 31,
        }, 1);
        const isoCalendarDay = formatIsoCalendarDay(addDaysResult);

        expect(isoCalendarDay).toBe('0002-01-01');
    });
});

describe('todayInTimeZone', () => {
    it('uses the calendar day of the time zone, not of UTC', () => {
        const lateUtcEvening = new Date('2026-09-30T22:30:00Z');

        const todayInTimeZoneResult2 = todayInTimeZone('Europe/Madrid', lateUtcEvening);
        const isoCalendarDay2 = formatIsoCalendarDay(todayInTimeZoneResult2);

        expect(isoCalendarDay2).toBe('2026-10-01');
        const todayInTimeZoneResult = todayInTimeZone('UTC', lateUtcEvening);
        const isoCalendarDay = formatIsoCalendarDay(todayInTimeZoneResult);

        expect(isoCalendarDay).toBe('2026-09-30');
    });
});
