import {
    describe, expect, it,
} from 'vitest';

import {
    dailyHabitsOfNote, readDailyHabits, readDailyHabitValue,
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
                property: 'c',
                section: 'morning',
                retired: true,
            },
            {
                notePath: 'A.md',
                property: 'a',
                section: 'morning',
                retired: false,
            },
            {
                notePath: 'B.md',
                property: 'b',
                section: 'evening',
                retired: false,
            },
        ]);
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
                    'daily-habit': 'day-habit',
                    'daily-habit-section': 'day',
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
        ], (path, property) => invalid.push(`${path} ${property}`));
        const properties = habits.map(({ property }) => property);

        expect(properties).toEqual(['shower']);
        expect(invalid).toEqual([
            'Note 1.md daily-habit',
            'Note 2.md daily-habit',
            'Note 3.md daily-habit-section',
            'Note 4.md daily-habit-order',
            'Note 5.md daily-habit-retired',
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
        const shower = habits.find(({ property }) => property === 'shower')!;
        const values = [
            { shower: true },
            { shower: false },
            { shower: null },
            { shower: 'maybe' },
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
            'wake-up': null,
            journal: true,
        };
        const morning = dailyHabitsOfNote(habits, 'morning', frontmatter).map(({ property }) => property);
        const evening = dailyHabitsOfNote(habits, 'evening', frontmatter).map(({ property }) => property);

        expect(morning).toEqual(['wake-up']);
        expect(evening).toEqual(['journal']);
    });
});
