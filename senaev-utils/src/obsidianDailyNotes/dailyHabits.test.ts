import {
    describe, expect, it,
} from 'vitest';

import {
    dailyHabitLinkPath, dailyHabitOccursOn, dailyHabitsOfNote, readDailyHabits, readDailyHabitValue,
} from './dailyHabits';

function readValid(notes: Parameters<typeof readDailyHabits>[0]): ReturnType<typeof readDailyHabits> {
    return readDailyHabits(notes, (path, property) => {
        throw new Error(`Unexpected invalid habit ${path} ${property}`);
    });
}

describe('readDailyHabits', () => {
    it('reads habits sorted by order, then by note path, and skips notes without one', () => {
        const habits = readValid([
            {
                path: 'B.md',
                frontmatter: {
                    'daily-habit': 'b',
                    'daily-habit-section': 'evening',
                },
            },
            {
                path: 'C.md',
                frontmatter: {
                    'daily-habit': 'c',
                    'daily-habit-section': 'morning',
                    'daily-habit-order': 10,
                    'daily-habit-retired': true,
                },
            },
            {
                path: 'A.md',
                frontmatter: {
                    'daily-habit': 'a',
                    'daily-habit-section': 'morning',
                    'daily-habit-order': null,
                },
            },
            {
                path: 'Other.md',
                frontmatter: { 'evening-reminder': 'Journal' },
            },
        ]);

        expect(habits).toEqual([
            {
                notePath: 'C.md',
                property: 'daily-habit__c',
                section: 'morning',
                label: 'C',
                schedule: null,
                heading: null,
                retired: true,
            },
            {
                notePath: 'A.md',
                property: 'daily-habit__a',
                section: 'morning',
                label: 'A',
                schedule: null,
                heading: null,
                retired: false,
            },
            {
                notePath: 'B.md',
                property: 'daily-habit__b',
                section: 'evening',
                label: 'B',
                schedule: null,
                heading: null,
                retired: false,
            },
        ]);
    });

    it('reads a day habit with a schedule, a label and a heading', () => {
        const [habit] = readValid([
            {
                path: 'work/Work achievements.md',
                frontmatter: {
                    'daily-habit': 'work-achievements',
                    'daily-habit-section': 'day',
                    'daily-habit-schedule': 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
                    'daily-habit-label': '  Write work achievements ',
                    'daily-habit-heading': '{{day}}',
                },
            },
        ]);

        expect(habit).toEqual({
            notePath: 'work/Work achievements.md',
            property: 'daily-habit__work-achievements',
            section: 'day',
            label: 'Write work achievements',
            schedule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
            heading: '{{day}}',
            retired: false,
        });
        // 2026-12-11 is a Friday, 2026-12-12 a Saturday.
        const onFriday = dailyHabitOccursOn(habit!, '2026-12-11');
        const onSaturday = dailyHabitOccursOn(habit!, '2026-12-12');
        const link = dailyHabitLinkPath(habit!, '2026-12-11');

        expect(onFriday).toBe(true);
        expect(onSaturday).toBe(false);
        expect(link).toBe('work/Work achievements#2026-12-11');
    });

    it('expects a habit without a schedule every day, and links to its note without a heading', () => {
        const [habit] = readValid([
            {
                path: 'Shower.md',
                frontmatter: {
                    'daily-habit': 'shower',
                    'daily-habit-section': 'morning',
                },
            },
        ]);

        const occurs = dailyHabitOccursOn(habit!, '2026-12-12');
        const link = dailyHabitLinkPath(habit!, '2026-12-12');

        expect(occurs).toBe(true);
        expect(link).toBe('Shower');
    });

    it('reports and skips invalid definitions and duplicate properties', () => {
        const invalid: string[] = [];
        const valid = {
            'daily-habit': 'shower',
            'daily-habit-section': 'morning',
        };
        const habits = readDailyHabits([
            {
                path: 'Note 0.md',
                frontmatter: valid,
            },
            {
                path: 'Note 1.md',
                frontmatter: valid,
            },
            {
                path: 'Note 2.md',
                frontmatter: {
                    ...valid,
                    'daily-habit': 'with space',
                },
            },
            {
                path: 'Note 3.md',
                frontmatter: {
                    ...valid,
                    'daily-habit': 'noon-habit',
                    'daily-habit-section': 'noon',
                },
            },
            {
                path: 'Note 4.md',
                frontmatter: {
                    ...valid,
                    'daily-habit': 'ordered',
                    'daily-habit-order': 'first',
                },
            },
            {
                path: 'Note 5.md',
                frontmatter: {
                    ...valid,
                    'daily-habit': 'retired',
                    'daily-habit-retired': 'yes',
                },
            },
            {
                path: 'Note 6.md',
                frontmatter: {
                    ...valid,
                    'daily-habit': 'scheduled',
                    'daily-habit-schedule': 'every sunday',
                },
            },
            {
                path: 'Note 7.md',
                frontmatter: {
                    ...valid,
                    'daily-habit': 'labelled',
                    'daily-habit-label': ' ',
                },
            },
            {
                path: 'Note 8.md',
                frontmatter: {
                    ...valid,
                    'daily-habit': 'headed',
                    'daily-habit-heading': '{{week}}',
                },
            },
        ], (path, property) => invalid.push(`${path} ${property}`));
        const properties = habits.map(({ property }) => property);

        expect(properties).toEqual(['daily-habit__shower']);
        expect(invalid).toEqual([
            'Note 1.md daily-habit',
            'Note 2.md daily-habit',
            'Note 3.md daily-habit-section',
            'Note 4.md daily-habit-order',
            'Note 5.md daily-habit-retired',
            'Note 6.md daily-habit-schedule',
            'Note 7.md daily-habit-label',
            'Note 8.md daily-habit-heading',
        ]);
    });
});

describe('readDailyHabitValue and dailyHabitsOfNote', () => {
    const habits = readValid([
        {
            path: 'Shower.md',
            frontmatter: {
                'daily-habit': 'shower',
                'daily-habit-section': 'morning',
            },
        },
        {
            path: 'Wake up.md',
            frontmatter: {
                'daily-habit': 'wake-up',
                'daily-habit-section': 'morning',
            },
        },
        {
            path: 'Journal.md',
            frontmatter: {
                'daily-habit': 'journal',
                'daily-habit-section': 'evening',
            },
        },
    ]);

    it('reads done, skipped, not marked and not expected', () => {
        const shower = habits.find(({ property }) => property === 'daily-habit__shower')!;
        const values = [
            { 'daily-habit__shower': true },
            { 'daily-habit__shower': false },
            { 'daily-habit__shower': null },
            { 'daily-habit__shower': 'maybe' },
            {},
            undefined,
        ].map((frontmatter) => readDailyHabitValue(shower, frontmatter));

        expect(values).toEqual([
            true,
            false,
            null,
            null,
            undefined,
            undefined,
        ]);
    });

    it('lists the habits of a section that the note has', () => {
        const frontmatter = {
            'daily-habit__wake-up': null,
            'daily-habit__journal': true,
        };
        const morning = dailyHabitsOfNote(habits, 'morning', frontmatter).map(({ property }) => property);
        const evening = dailyHabitsOfNote(habits, 'evening', frontmatter).map(({ property }) => property);

        expect(morning).toEqual(['daily-habit__wake-up']);
        expect(evening).toEqual(['daily-habit__journal']);
    });
});
