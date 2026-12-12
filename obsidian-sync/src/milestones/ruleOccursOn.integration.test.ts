import {
    describe, expect, it,
} from 'vitest';

import {
    addDays, type CalendarDay, formatIsoCalendarDay,
} from './calendarDay';
// Copied from `obsidian-personal-tools/src/milestones/`; keep both copies in sync.
import ruleTestVectors from './test-utils/rule-test-vectors.test-util.json';
import { ruleOccursOn } from './ruleOccursOn';

interface RuleTestVector {
    name: string;
    rule: string;
    year: number;
    dates: string[];
}

const { vectors }: { vectors: RuleTestVector[] } = ruleTestVectors;

function daysOfYear(year: number): CalendarDay[] {
    const days: CalendarDay[] = [];

    for (let day: CalendarDay = {
        year,
        month: 1,
        date: 1,
    }; day.year === year; day = addDays(day, 1)) {
        days.push(day);
    }

    return days;
}

function datesOfRuleIn(rule: string, year: number): string[] {
    return daysOfYear(year)
        .filter((day) => ruleOccursOn(rule, day))
        .map(formatIsoCalendarDay);
}

describe('rule-test-vectors.test-util.json', () => {
    it('has vectors', () => {
        expect(vectors.length).toBeGreaterThan(0);
    });

    for (const vector of vectors) {
        it(`${vector.name}, ${vector.year}`, () => {
            const datesOfRuleInResult = datesOfRuleIn(vector.rule, vector.year);

            expect(datesOfRuleInResult).toEqual(vector.dates);
        });
    }
});

describe('last Sunday of November', () => {
    // In 2020-2030, 30 November falls on each day of the week, in leap and common years.
    it('matches exactly one November Sunday in the last week, 2020-2030', () => {
        for (let year = 2020; year <= 2030; year += 1) {
            const matches = daysOfYear(year).filter((day) => ruleOccursOn('FREQ=YEARLY;BYMONTH=11;BYDAY=-1SU', day));

            expect(matches).toHaveLength(1);

            const [match] = matches;

            expect(match?.month).toBe(11);
            const uTCDay = new Date(Date.UTC(year, 10, match?.date)).getUTCDay();

            expect(uTCDay).toBe(0);
            expect(match?.date).toBeGreaterThanOrEqual(24);
        }
    });
});
