import {
    describe, expect, it,
} from 'vitest';

import { formatDateInTimeZone } from './formatDateInTimeZone';

describe('formatDateInTimeZone', () => {
    it.each([
        {
            moment: '2026-12-29T23:00:05Z',
            timeZone: 'Europe/Madrid',
            expected: '2026-12-30T00:00:05+01:00',
        },
        {
            moment: '2026-07-01T10:00:00Z',
            timeZone: 'Europe/Madrid',
            expected: '2026-07-01T12:00:00+02:00',
        },
        {
            moment: '2026-12-30T00:05:00Z',
            timeZone: 'America/New_York',
            expected: '2026-12-29T19:05:00-05:00',
        },
        {
            moment: '2026-12-30T00:05:00Z',
            timeZone: 'UTC',
            expected: '2026-12-30T00:05:00+00:00',
        },
    ])('formats $moment in $timeZone', ({
        moment, timeZone, expected,
    }) => {
        const date = new Date(moment);
        const formatted = formatDateInTimeZone(date, timeZone);

        expect(formatted).toBe(expected);
    });
});
