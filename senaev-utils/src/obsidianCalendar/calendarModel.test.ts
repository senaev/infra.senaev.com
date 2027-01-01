import {
    describe, expect, it,
} from 'vitest';

import {
    buildYearGrid, countGridColumns, widestGrid,
} from './calendarGrid';
import { buildCalendarModel } from './calendarModel';
import {
    buildMentionCalendar,
    buildReminderCalendar,
    checkCalendarEntries,
    linksToNote,
    reminderCalendarEntries,
    wikiLinkPaths,
    type ResolveLink,
} from './noteCalendar';

/** A vault with two notes named Calendar, as Obsidian would resolve links in it. */
const VAULT_LINKS: Record<string, string> = {
    Gym: 'health/Gym.md',
    'health/Gym': 'health/Gym.md',
    Other: 'Other.md',
    'work/Calendar': 'work/Calendar.md',
    '../../Journal': 'Journal.md',
};

const resolveLink: ResolveLink = (linkpath) => VAULT_LINKS[linkpath] ?? null;

const GYM = {
    name: 'Gym',
    path: 'health/Gym.md',
};

describe('wikiLinkPaths', () => {
    it('takes the path before a heading or an alias', () => {
        const wikiLinkPathsResult = wikiLinkPaths('[[Gym]] [[work/Calendar#Week 1|Plan]] [[Journal|J]] [[#here]]');

        expect(wikiLinkPathsResult).toEqual([
            'Gym',
            'work/Calendar',
            'Journal',
        ]);
    });
});

describe('linksToNote', () => {
    it('matches a plain, heading, aliased and path-qualified link to the note', () => {
        const linksToNoteResult = linksToNote('Do [[Gym]] now', 'periodic/day/2026-11-25.md', GYM, resolveLink);

        expect(linksToNoteResult).toBe(true);
        const linksToNoteResult3 = linksToNote('[[Gym#2026-11-25|Gym]]', 'periodic/day/2026-11-25.md', GYM, resolveLink);

        expect(linksToNoteResult3).toBe(true);
        const linksToNoteResult2 = linksToNote('[[Gym|Training]]', 'periodic/day/2026-11-25.md', GYM, resolveLink);

        expect(linksToNoteResult2).toBe(true);
        const linksToNoteResult4 = linksToNote('[[health/Gym|Training]]', 'periodic/day/2026-11-25.md', GYM, resolveLink);

        expect(linksToNoteResult4).toBe(true);
    });

    it('resolves a path-qualified link of the template, not just its name', () => {
        const calendar = {
            name: 'Calendar',
            path: 'work/Calendar.md',
        };
        const journal = {
            name: 'Journal',
            path: 'Journal.md',
        };

        const linksToNoteResult2 = linksToNote('[[work/Calendar|Check the calendar]]', 'periodic/day/a.md', calendar, resolveLink);

        expect(linksToNoteResult2).toBe(true);
        const linksToNoteResult = linksToNote('[[../../Journal|Journal]]', 'periodic/day/a.md', journal, resolveLink);

        expect(linksToNoteResult).toBe(true);
    });

    it('does not match another note with the same name, another note or unlinked text', () => {
        const otherCalendar = {
            name: 'Calendar',
            path: 'home/Calendar.md',
        };

        const linksToNoteResult3 = linksToNote('[[work/Calendar]]', 'periodic/day/a.md', otherCalendar, resolveLink);

        expect(linksToNoteResult3).toBe(false);
        const linksToNoteResult = linksToNote('[[Other]] Gym', 'periodic/day/a.md', GYM, resolveLink);

        expect(linksToNoteResult).toBe(false);
        const linksToNoteResult2 = linksToNote('Gym without a link', 'periodic/day/a.md', GYM, resolveLink);

        expect(linksToNoteResult2).toBe(false);
    });
});

describe('reminderCalendarEntries', () => {
    it('keeps only reminders of real daily notes that link to the note', () => {
        const entries = reminderCalendarEntries(
            [
                {
                    path: 'periodic/day/2026-11-25.md',
                    description: '[[Gym]]',
                    status: 'done',
                },
                {
                    path: 'periodic/day/2026-11-25 2.md',
                    description: '[[Gym]]',
                    status: 'done',
                },
                {
                    path: 'periodic/day/2026-02-30.md',
                    description: '[[Gym]]',
                    status: 'done',
                },
                {
                    path: 'periodic/quarter/2025q1.md',
                    description: '[[Gym]]',
                    status: 'open',
                },
                {
                    path: 'tasks_stream.md',
                    description: '[[Gym]]',
                    status: 'open',
                },
                {
                    path: 'periodic/day/2026-11-24.md',
                    description: '[[Other]]',
                    status: 'open',
                },
            ],
            GYM,
            resolveLink
        );

        expect(entries).toEqual([
            {
                day: '2026-11-25',
                kind: 'done',
            },
        ]);
    });
});

describe('buildCalendarModel', () => {
    it('counts per kind, per year and per day, and lets the first kind win the day', () => {
        const model = buildReminderCalendar(
            [
                {
                    path: 'periodic/day/2024-05-01.md',
                    description: '[[A]]',
                    status: 'done',
                },
                {
                    path: 'periodic/day/2026-01-02.md',
                    description: '[[A]]',
                    status: 'done',
                },
                {
                    path: 'periodic/day/2026-01-02.md',
                    description: '[[A#x|A]]',
                    status: 'open',
                },
                {
                    path: 'periodic/day/2026-01-03.md',
                    description: '[[A]]',
                    status: 'cancelled',
                },
            ],
            {
                name: 'A',
                path: 'A.md',
            },
            () => 'A.md',
            []
        );

        expect(model.counts).toEqual({
            open: 1,
            cancelled: 1,
            done: 2,
        });
        const mappedItems = model.years.map((year) => year.year);

        expect(mappedItems).toEqual([
            '2024',
            '2025',
            '2026',
        ]);
        expect(model.years[1]?.counts).toEqual({
            open: 0,
            cancelled: 0,
            done: 0,
        });
        expect(model.years[2]?.counts).toEqual({
            open: 1,
            cancelled: 1,
            done: 1,
        });

        const busyDay = model.years[2]?.days.get('2026-01-02');

        expect(busyDay?.kind).toBe('open');
        expect(busyDay?.counts).toEqual({
            open: 1,
            cancelled: 0,
            done: 1,
        });
    });

    it('is empty without entries and ignores invalid days and unknown kinds', () => {
        expect(buildCalendarModel(['a'], []).years).toEqual([]);

        const model = buildCalendarModel(['a'], [
            {
                day: 'tasks_stream.md',
                kind: 'a',
            },
            {
                day: '2026-11-25',
                kind: 'b' as 'a',
            },
        ]);

        expect(model.years).toEqual([]);
        expect(model.counts).toEqual({ a: 0 });
    });
});

describe('buildMentionCalendar', () => {
    it('lists the daily notes that link to the note, and no other source', () => {
        const model = buildMentionCalendar(
            {
                'periodic/day/2026-11-24.md': {
                    'Gym.md': 2,
                    'Other.md': 1,
                },
                'periodic/day/2026-11-25.md': { 'Other.md': 1 },
                'periodic/week/2026w48.md': { 'Gym.md': 1 },
                'periodic/day/2026-11-26 2.md': { 'Gym.md': 1 },
            },
            'Gym.md'
        );

        expect(model.counts).toEqual({ mention: 1 });
        expect([...(model.years[0]?.days.keys() ?? [])]).toEqual(['2026-11-24']);
    });
});

describe('buildYearGrid', () => {
    it('lays months out as Monday-first columns of 7 with null padding', () => {
        const months = buildYearGrid(2026);
        const november = months[10];

        // 2026-11-01 is a Sunday: six empty slots, then the 1st, in the first column.
        expect(november?.weeks[0]).toEqual([
            null,
            null,
            null,
            null,
            null,
            null,
            '2026-11-01',
        ]);
        const allMatch = november?.weeks.every((week) => week.length === 7);

        expect(allMatch).toBe(true);
        const filteredItems = november?.weeks.flat().filter((day) => day !== null);

        expect(filteredItems).toHaveLength(30);
    });

    it('marks a month that starts right after a month that ends on the last row', () => {
        const months = buildYearGrid(2026);

        // 2026-05-31 is a Sunday, so June would touch May. No other month of 2026 ends on a Sunday.
        const mappedItems = months.filter((month) => month.separated).map((month) => month.month);

        expect(mappedItems).toEqual([6]);
        expect(months[0]?.separated).toBe(false);

        // With Sunday-first weeks the last row is Saturday: 2026-01-31, 2026-02-28 and 2026-10-31 are Saturdays.
        const mappedItems2 = buildYearGrid(2026, 0).filter((month) => month.separated).map((month) => month.month);

        expect(mappedItems2).toEqual([
            2,
            3,
            11,
        ]);
    });

    it('counts the week columns and the separators of a year', () => {
        const months = buildYearGrid(2026);
        const { weekColumns, separators } = countGridColumns(months);

        // Every month has its own columns: a month of 28 to 31 days spans 5 or 6 week columns, and 4 when it
        // is a February that starts on the first day of the week.
        const reducedValue = months.reduce((sum, month) => sum + month.weeks.length, 0);

        expect(weekColumns).toBe(reducedValue);
        expect(weekColumns).toBeGreaterThanOrEqual(12 * 4);
        expect(weekColumns).toBeLessThanOrEqual(12 * 6);
        expect(separators).toBe(1);
        const countGridColumnsResult = countGridColumns([]);

        expect(countGridColumnsResult).toEqual({
            weekColumns: 0,
            separators: 0,
        });
    });

    it('picks the widest of several years, breaking a tie in columns by the gaps', () => {
        // A grid is `columns` cells and `cellGaps` gaps wide, plus 11 gaps between months.
        const cell = 10;
        const gap = 1.5;
        const years = [
            2021,
            2022,
            2023,
            2024,
            2025,
            2026,
        ].map((year) => buildYearGrid(year));
        const widthOf = (months: ReturnType<typeof buildYearGrid>) => {
            const size = widestGrid([months]);

            if (size === null) {
                return 0;
            }

            return size.columns * cell + size.cellGaps * gap + 11 * gap;
        };
        const widest = widestGrid(years);

        // Several of these years have the same number of columns, so only the gaps tell them apart.
        expect(new Set(years.map((months) => widestGrid([months])?.columns)).size).toBeLessThan(years.length);
        expect(widest).not.toBeNull();
        const mappedItems = years.map(widthOf);
        const maxResult = Math.max(...mappedItems);

        expect(widest === null ? 0 : widest.columns * cell + widest.cellGaps * gap + 11 * gap)
            .toBe(maxResult);
        const widestGridResult = widestGrid([]);

        expect(widestGridResult).toBeNull();
    });

    it('starts the week on Sunday on request and handles leap years', () => {
        const february = buildYearGrid(2024, 0)[1];

        // 2024-02-01 is a Thursday.
        const indexOfResult = february?.weeks[0]?.indexOf('2024-02-01');

        expect(indexOfResult).toBe(4);
        const filteredItems = february?.weeks.flat().filter((day) => day !== null);

        expect(filteredItems).toHaveLength(29);
    });
});

describe('checkCalendarEntries and buildReminderCalendar with habits', () => {
    const habit = {
        notePath: 'health/Gym.md',
        person: 'senaev',
        property: 'gym',
        section: 'morning' as const,
        label: 'Gym',
        schedule: null,
        heading: null,
    };

    it('reads done, cancelled and open from the frontmatter of daily notes', () => {
        const entries = checkCalendarEntries([
            {
                path: 'periodic/day/2026-12-01.md',
                frontmatter: { gym: true },
            },
            {
                path: 'periodic/day/2026-12-02.md',
                frontmatter: { gym: false },
            },
            {
                path: 'periodic/day/2026-12-03.md',
                frontmatter: { gym: null },
            },
            {
                path: 'periodic/day/2026-12-04.md',
                frontmatter: { other: true },
            },
            {
                path: 'periodic/day/2026-12-05.md',
                frontmatter: undefined,
            },
            {
                path: 'Other.md',
                frontmatter: { gym: true },
            },
        ], habit);

        expect(entries).toEqual([
            {
                day: '2026-12-01',
                kind: 'done',
            },
            {
                day: '2026-12-02',
                kind: 'cancelled',
            },
            {
                day: '2026-12-03',
                kind: 'open',
            },
        ]);
    });

    it('prefers the habit value over a checkbox of the same day', () => {
        const reminders = [
            {
                path: 'periodic/day/2026-12-01.md',
                description: '[[Gym]]',
                status: 'open' as const,
            },
            {
                path: 'periodic/day/2026-11-30.md',
                description: '[[Gym]]',
                status: 'done' as const,
            },
        ];
        const habitEntries = checkCalendarEntries([
            {
                path: 'periodic/day/2026-12-01.md',
                frontmatter: { gym: true },
            },
        ], habit);
        const model = buildReminderCalendar(reminders, GYM, resolveLink, habitEntries);

        expect(model.counts).toEqual({
            open: 0,
            cancelled: 0,
            done: 2,
        });
    });
});
