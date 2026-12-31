import {
    describe, expect, it,
} from 'vitest';

import {
    diaryCheckLinkPath, diaryCheckOccursOn, diaryChecksOfNote, readDiaryChecks, readDiaryCheckValue,
} from './diaryChecks';

function readValid(notes: Parameters<typeof readDiaryChecks>[0]): ReturnType<typeof readDiaryChecks> {
    return readDiaryChecks(notes, (path, property) => {
        throw new Error(`Unexpected invalid habit ${path} ${property}`);
    });
}

describe('readDiaryChecks', () => {
    it('sorts by section in the order of a day before the order of a habit', () => {
        const habits = readValid([
            {
                path: 'Journal.md',
                frontmatter: {
                    diary_check: 'journal',
                    'diary_check-section': 'evening',
                    'diary_check-order': 10,
                },
            },
            {
                path: 'Work.md',
                frontmatter: {
                    diary_check: 'work',
                    'diary_check-section': 'day',
                    'diary_check-order': 60,
                },
            },
            {
                path: 'Shower.md',
                frontmatter: {
                    diary_check: 'shower',
                    'diary_check-section': 'morning',
                },
            },
        ]);

        const properties = habits.map(({ property }) => property);

        expect(properties).toEqual([
            'diary_check-shower',
            'diary_check-work',
            'diary_check-journal',
        ]);
    });

    it('reads habits sorted by order, then by note path, and skips notes without one', () => {
        const habits = readValid([
            {
                path: 'B.md',
                frontmatter: {
                    diary_check: 'b',
                    'diary_check-section': 'evening',
                },
            },
            {
                path: 'C.md',
                frontmatter: {
                    diary_check: 'c',
                    'diary_check-section': 'morning',
                    'diary_check-order': 10,
                },
            },
            {
                path: 'A.md',
                frontmatter: {
                    diary_check: 'a',
                    'diary_check-section': 'morning',
                    'diary_check-order': null,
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
                property: 'diary_check-c',
                section: 'morning',
                label: 'C',
                schedule: null,
                heading: null,
            },
            {
                notePath: 'A.md',
                property: 'diary_check-a',
                section: 'morning',
                label: 'A',
                schedule: null,
                heading: null,
            },
            {
                notePath: 'B.md',
                property: 'diary_check-b',
                section: 'evening',
                label: 'B',
                schedule: null,
                heading: null,
            },
        ]);
    });

    it('reads a day habit with a schedule, a label and a heading', () => {
        const [habit] = readValid([
            {
                path: 'work/Work achievements.md',
                frontmatter: {
                    diary_check: 'work_achievements',
                    'diary_check-section': 'day',
                    'diary_check-schedule': 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
                    'diary_check-label': '  Write work achievements ',
                    'diary_check-heading': '{{day}}',
                },
            },
        ]);

        expect(habit).toEqual({
            notePath: 'work/Work achievements.md',
            property: 'diary_check-work_achievements',
            section: 'day',
            label: 'Write work achievements',
            schedule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
            heading: '{{day}}',
        });
        // 2026-12-11 is a Friday, 2026-12-12 a Saturday.
        const onFriday = diaryCheckOccursOn(habit!, '2026-12-11');
        const onSaturday = diaryCheckOccursOn(habit!, '2026-12-12');
        const link = diaryCheckLinkPath(habit!, '2026-12-11');

        expect(onFriday).toBe(true);
        expect(onSaturday).toBe(false);
        expect(link).toBe('work/Work achievements#2026-12-11');
    });

    it('expects a habit without a schedule every day, and links to its note without a heading', () => {
        const [habit] = readValid([
            {
                path: 'Shower.md',
                frontmatter: {
                    diary_check: 'shower',
                    'diary_check-section': 'morning',
                },
            },
        ]);

        const occurs = diaryCheckOccursOn(habit!, '2026-12-12');
        const link = diaryCheckLinkPath(habit!, '2026-12-12');

        expect(occurs).toBe(true);
        expect(link).toBe('Shower');
    });

    it('stops expecting a habit after the UNTIL day of its schedule', () => {
        const [habit] = readValid([
            {
                path: 'Smoke.md',
                frontmatter: {
                    diary_check: 'do_not_smoke',
                    'diary_check-section': 'evening',
                    'diary_check-schedule': 'FREQ=DAILY;UNTIL=20261212',
                },
            },
        ]);

        const days = [
            '2026-12-12',
            '2026-12-13',
            '2027-01-01',
        ].map((day) => diaryCheckOccursOn(habit!, day));

        expect(days).toEqual([
            true,
            false,
            false,
        ]);
    });

    it('reports and skips invalid definitions and duplicate properties', () => {
        const invalid: string[] = [];
        const valid = {
            diary_check: 'shower',
            'diary_check-section': 'morning',
        };
        const habits = readDiaryChecks([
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
                    diary_check: 'with space',
                },
            },
            {
                path: 'Note 3.md',
                frontmatter: {
                    ...valid,
                    diary_check: 'noon_habit',
                    'diary_check-section': 'noon',
                },
            },
            {
                path: 'Note 4.md',
                frontmatter: {
                    ...valid,
                    diary_check: 'ordered',
                    'diary_check-order': 'first',
                },
            },
            {
                path: 'Note 6.md',
                frontmatter: {
                    ...valid,
                    diary_check: 'scheduled',
                    'diary_check-schedule': 'every sunday',
                },
            },
            {
                path: 'Note 7.md',
                frontmatter: {
                    ...valid,
                    diary_check: 'labelled',
                    'diary_check-label': ' ',
                },
            },
            {
                path: 'Note 8.md',
                frontmatter: {
                    ...valid,
                    diary_check: 'headed',
                    'diary_check-heading': '{{week}}',
                },
            },
            {
                path: 'Note 9.md',
                frontmatter: {
                    ...valid,
                    diary_check: 'call-mom',
                },
            },
            {
                path: 'Note 9b.md',
                frontmatter: {
                    ...valid,
                    diary_check: 'order',
                },
            },
        ], (path, property) => invalid.push(`${path} ${property}`));
        const properties = habits.map(({ property }) => property);

        expect(properties).toEqual(['diary_check-shower']);
        expect(invalid).toEqual([
            'Note 1.md diary_check',
            'Note 2.md diary_check',
            'Note 3.md diary_check-section',
            'Note 4.md diary_check-order',
            'Note 6.md diary_check-schedule',
            'Note 7.md diary_check-label',
            'Note 8.md diary_check-heading',
            'Note 9.md diary_check',
            'Note 9b.md diary_check',
        ]);
    });
});

describe('readDiaryCheckValue and diaryChecksOfNote', () => {
    const habits = readValid([
        {
            path: 'Shower.md',
            frontmatter: {
                diary_check: 'shower',
                'diary_check-section': 'morning',
            },
        },
        {
            path: 'Wake up.md',
            frontmatter: {
                diary_check: 'wake_up',
                'diary_check-section': 'morning',
            },
        },
        {
            path: 'Journal.md',
            frontmatter: {
                diary_check: 'journal',
                'diary_check-section': 'evening',
            },
        },
    ]);

    it('reads done, cancelled, not marked and not expected', () => {
        const shower = habits.find(({ property }) => property === 'diary_check-shower')!;
        const values = [
            { 'diary_check-shower': true },
            { 'diary_check-shower': false },
            { 'diary_check-shower': null },
            { 'diary_check-shower': 'maybe' },
            {},
            undefined,
        ].map((frontmatter) => readDiaryCheckValue(shower, frontmatter));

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
            'diary_check-wake_up': null,
            'diary_check-journal': true,
        };
        const morning = diaryChecksOfNote(habits, 'morning', frontmatter).map(({ property }) => property);
        const evening = diaryChecksOfNote(habits, 'evening', frontmatter).map(({ property }) => property);

        expect(morning).toEqual(['diary_check-wake_up']);
        expect(evening).toEqual(['diary_check-journal']);
    });
});
