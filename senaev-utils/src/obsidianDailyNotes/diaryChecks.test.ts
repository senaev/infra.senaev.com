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
                    'diary_tracking-section': 'evening',
                    'diary_tracking-order': 10,
                },
            },
            {
                path: 'Work.md',
                frontmatter: {
                    diary_check: 'work',
                    'diary_tracking-section': 'day',
                    'diary_tracking-order': 60,
                },
            },
            {
                path: 'Shower.md',
                frontmatter: {
                    diary_check: 'shower',
                    'diary_tracking-section': 'morning',
                },
            },
        ]);

        const properties = habits.map(({ property }) => property);

        expect(properties).toEqual([
            'diary_check-senaev-shower',
            'diary_check-senaev-work',
            'diary_check-senaev-journal',
        ]);
    });

    it('reads habits sorted by order, then by note path, and skips notes without one', () => {
        const habits = readValid([
            {
                path: 'B.md',
                frontmatter: {
                    diary_check: 'b',
                    'diary_tracking-section': 'evening',
                },
            },
            {
                path: 'C.md',
                frontmatter: {
                    diary_check: 'c',
                    'diary_tracking-section': 'morning',
                    'diary_tracking-order': 10,
                },
            },
            {
                path: 'A.md',
                frontmatter: {
                    diary_check: 'a',
                    'diary_tracking-section': 'morning',
                    'diary_tracking-order': null,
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
                person: 'senaev',
                property: 'diary_check-senaev-c',
                section: 'morning',
                label: 'C',
                schedule: null,
                heading: null,
            },
            {
                notePath: 'A.md',
                person: 'senaev',
                property: 'diary_check-senaev-a',
                section: 'morning',
                label: 'A',
                schedule: null,
                heading: null,
            },
            {
                notePath: 'B.md',
                person: 'senaev',
                property: 'diary_check-senaev-b',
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
                    'diary_tracking-section': 'day',
                    'diary_tracking-schedule': 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
                    'diary_tracking-label': '  Write work achievements ',
                    'diary_tracking-heading': '{{day}}',
                },
            },
        ]);

        expect(habit).toEqual({
            notePath: 'work/Work achievements.md',
            person: 'senaev',
            property: 'diary_check-senaev-work_achievements',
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
                    'diary_tracking-section': 'morning',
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
                    'diary_tracking-section': 'evening',
                    'diary_tracking-schedule': 'FREQ=DAILY;UNTIL=20261212',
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
            'diary_tracking-section': 'morning',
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
                    'diary_tracking-section': 'noon',
                },
            },
            {
                path: 'Note 4.md',
                frontmatter: {
                    ...valid,
                    diary_check: 'ordered',
                    'diary_tracking-order': 'first',
                },
            },
            {
                path: 'Note 6.md',
                frontmatter: {
                    ...valid,
                    diary_check: 'scheduled',
                    'diary_tracking-schedule': 'every sunday',
                },
            },
            {
                path: 'Note 7.md',
                frontmatter: {
                    ...valid,
                    diary_check: 'labelled',
                    'diary_tracking-label': ' ',
                },
            },
            {
                path: 'Note 8.md',
                frontmatter: {
                    ...valid,
                    diary_check: 'headed',
                    'diary_tracking-heading': '{{week}}',
                },
            },
            {
                path: 'Note 9.md',
                frontmatter: {
                    ...valid,
                    diary_check: 'call-mom',
                },
            },
        ], (path, property) => invalid.push(`${path} ${property}`));
        const properties = habits.map(({ property }) => property);

        expect(properties).toEqual(['diary_check-senaev-shower']);
        expect(invalid).toEqual([
            'Note 1.md diary_check',
            'Note 2.md diary_check',
            'Note 3.md diary_tracking-section',
            'Note 4.md diary_tracking-order',
            'Note 6.md diary_tracking-schedule',
            'Note 7.md diary_tracking-label',
            'Note 8.md diary_tracking-heading',
            'Note 9.md diary_check',
        ]);
    });
});

describe('readDiaryCheckValue and diaryChecksOfNote', () => {
    const habits = readValid([
        {
            path: 'Shower.md',
            frontmatter: {
                diary_check: 'shower',
                'diary_tracking-section': 'morning',
            },
        },
        {
            path: 'Wake up.md',
            frontmatter: {
                diary_check: 'wake_up',
                'diary_tracking-section': 'morning',
            },
        },
        {
            path: 'Journal.md',
            frontmatter: {
                diary_check: 'journal',
                'diary_tracking-section': 'evening',
            },
        },
    ]);

    it('reads done, cancelled, not marked and not expected', () => {
        const shower = habits.find(({ property }) => property === 'diary_check-senaev-shower')!;
        const values = [
            { 'diary_check-senaev-shower': true },
            { 'diary_check-senaev-shower': false },
            { 'diary_check-senaev-shower': null },
            { 'diary_check-senaev-shower': 'maybe' },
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
            'diary_check-senaev-wake_up': null,
            'diary_check-senaev-journal': true,
        };
        const morning = diaryChecksOfNote(habits, 'morning', frontmatter).map(({ property }) => property);
        const evening = diaryChecksOfNote(habits, 'evening', frontmatter).map(({ property }) => property);

        expect(morning).toEqual(['diary_check-senaev-wake_up']);
        expect(evening).toEqual(['diary_check-senaev-journal']);
    });
});
