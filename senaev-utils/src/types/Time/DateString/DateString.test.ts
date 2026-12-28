import {
    describe, expect, it,
} from 'vitest';

import { isDateString, shiftDateString } from './DateString';

describe('shiftDateString', () => {
    it.each([
        {
            day: '2026-12-31',
            days: 1,
            expected: '2027-01-01',
        },
        {
            day: '2028-03-01',
            days: -1,
            expected: '2028-02-29',
        },
        {
            day: '2026-12-30',
            days: 0,
            expected: '2026-12-30',
        },
    ])('shifts $day by $days days to $expected', ({
        day, days, expected,
    }) => {
        const shifted = shiftDateString(day, days);

        expect(shifted).toBe(expected);
    });
});

describe('isDateString', () => {
    it('accepts a YYYY-MM-DD of a day that exists', () => {
        for (const value of [
            '2026-12-18',
            '2024-02-29',
            '2000-02-29',
            '0099-01-01',
        ]) {
            const result = isDateString(value);

            expect(result, value).toBe(true);
        }
    });

    it('rejects days that do not exist, other formats and values that are not strings', () => {
        for (const value of [
            '2026-02-29',
            '1900-02-29',
            '2026-04-31',
            '2026-00-01',
            '2026-13-01',
            '2026-10-00',
            '2026-1-01',
            '2026-12-18T00:00:00.000Z',
            '',
            undefined,
            null,
            20261218,
            ['2026-12-18'],
            { date: '2026-12-18' },
        ]) {
            const result = isDateString(value);
            const label = JSON.stringify(value);

            expect(result, label).toBe(false);
        }
    });
});
