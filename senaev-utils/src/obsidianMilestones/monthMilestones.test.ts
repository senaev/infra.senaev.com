import {
    describe, expect, it,
} from 'vitest';

import { findMonthMilestone, formatMonthsAge } from './monthMilestones';

const MONTHS = [
    1,
    2,
    3,
    6,
    18,
];

function parseDay(iso: string) {
    const [
        year,
        month,
        date,
    ] = iso.split('-');

    return {
        year: Number(year),
        month: Number(month),
        date: Number(date),
    };
}

/** The month milestone of a child born on `birthIso`, for each of `isoDays`. */
function monthsOn(birthIso: string, isoDays: string[]): (number | undefined)[] {
    const birth = parseDay(birthIso);

    return isoDays.map((isoDay) => {
        const day = parseDay(isoDay);

        return findMonthMilestone(birth, MONTHS, day);
    });
}

describe('findMonthMilestone', () => {
    it('finds each configured month, counted from the start day', () => {
        const months = monthsOn('2026-05-10', [
            '2026-06-10',
            '2026-07-10',
            '2026-08-10',
            '2026-11-10',
            '2027-11-10',
        ]);

        expect(months).toEqual(MONTHS);
    });

    it('finds nothing on other days, nor on months that are not configured', () => {
        const months = monthsOn('2026-05-10', [
            '2026-05-10',
            '2026-06-11',
            '2026-09-10',
            '2027-05-10',
            '2028-11-10',
        ]);

        expect(months).toEqual([
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
        ]);
    });

    it('moves a date past the end of a short month to its last day', () => {
        const months = monthsOn('2027-12-31', [
            '2028-01-31',
            '2028-02-29',
            '2028-06-30',
            '2028-07-01',
        ]);

        expect(months).toEqual([
            1,
            2,
            6,
            undefined,
        ]);
    });
});

describe('formatMonthsAge', () => {
    it('words months under a year as months, and the rest as years', () => {
        const ages = [
            1,
            2,
            6,
            12,
            18,
            24,
        ].map(formatMonthsAge);

        expect(ages).toEqual([
            '1 month',
            '2 months',
            '6 months',
            '1 year',
            '1.5 years',
            '2 years',
        ]);
    });
});
