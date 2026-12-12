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
    it('reads habits sorted by order, then by note path, and skips notes without one', () => {
        const habits = readValid([
            {
                path: 'B.md',
                frontmatter: {
                    'diary-check': 'b',
                    'diary-check-section': 'evening',
                },
            },
            {
                path: 'C.md',
                frontmatter: {
                    'diary-check': 'c',
                    'diary-check-section': 'morning',
                    'diary-check-order': 10,
                    'diary-check-retired': true,
                },
            },
            {
                path: 'A.md',
                frontmatter: {
                    'diary-check': 'a',
                    'diary-check-section': 'morning',
                    'diary-check-order': null,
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
                property: 'diary-check__c',
                section: 'morning',
                label: 'C',
                schedule: null,
                heading: null,
                retired: true,
            },
            {
                notePath: 'A.md',
                property: 'diary-check__a',
                section: 'morning',
                label: 'A',
                schedule: null,
                heading: null,
                retired: false,
            },
            {
                notePath: 'B.md',
                property: 'diary-check__b',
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
                    'diary-check': 'work-achievements',
                    'diary-check-section': 'day',
                    'diary-check-schedule': 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
                    'diary-check-label': '  Write work achievements ',
                    'diary-check-heading': '{{day}}',
                },
            },
        ]);

        expect(habit).toEqual({
            notePath: 'work/Work achievements.md',
            property: 'diary-check__work-achievements',
            section: 'day',
            label: 'Write work achievements',
            schedule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
            heading: '{{day}}',
            retired: false,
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
                    'diary-check': 'shower',
                    'diary-check-section': 'morning',
                },
            },
        ]);

        const occurs = diaryCheckOccursOn(habit!, '2026-12-12');
        const link = diaryCheckLinkPath(habit!, '2026-12-12');

        expect(occurs).toBe(true);
        expect(link).toBe('Shower');
    });

    it('reports and skips invalid definitions and duplicate properties', () => {
        const invalid: string[] = [];
        const valid = {
            'diary-check': 'shower',
            'diary-check-section': 'morning',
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
                    'diary-check': 'with space',
                },
            },
            {
                path: 'Note 3.md',
                frontmatter: {
                    ...valid,
                    'diary-check': 'noon-habit',
                    'diary-check-section': 'noon',
                },
            },
            {
                path: 'Note 4.md',
                frontmatter: {
                    ...valid,
                    'diary-check': 'ordered',
                    'diary-check-order': 'first',
                },
            },
            {
                path: 'Note 5.md',
                frontmatter: {
                    ...valid,
                    'diary-check': 'retired',
                    'diary-check-retired': 'yes',
                },
            },
            {
                path: 'Note 6.md',
                frontmatter: {
                    ...valid,
                    'diary-check': 'scheduled',
                    'diary-check-schedule': 'every sunday',
                },
            },
            {
                path: 'Note 7.md',
                frontmatter: {
                    ...valid,
                    'diary-check': 'labelled',
                    'diary-check-label': ' ',
                },
            },
            {
                path: 'Note 8.md',
                frontmatter: {
                    ...valid,
                    'diary-check': 'headed',
                    'diary-check-heading': '{{week}}',
                },
            },
        ], (path, property) => invalid.push(`${path} ${property}`));
        const properties = habits.map(({ property }) => property);

        expect(properties).toEqual(['diary-check__shower']);
        expect(invalid).toEqual([
            'Note 1.md diary-check',
            'Note 2.md diary-check',
            'Note 3.md diary-check-section',
            'Note 4.md diary-check-order',
            'Note 5.md diary-check-retired',
            'Note 6.md diary-check-schedule',
            'Note 7.md diary-check-label',
            'Note 8.md diary-check-heading',
        ]);
    });
});

describe('readDiaryCheckValue and diaryChecksOfNote', () => {
    const habits = readValid([
        {
            path: 'Shower.md',
            frontmatter: {
                'diary-check': 'shower',
                'diary-check-section': 'morning',
            },
        },
        {
            path: 'Wake up.md',
            frontmatter: {
                'diary-check': 'wake-up',
                'diary-check-section': 'morning',
            },
        },
        {
            path: 'Journal.md',
            frontmatter: {
                'diary-check': 'journal',
                'diary-check-section': 'evening',
            },
        },
    ]);

    it('reads done, skipped, not marked and not expected', () => {
        const shower = habits.find(({ property }) => property === 'diary-check__shower')!;
        const values = [
            { 'diary-check__shower': true },
            { 'diary-check__shower': false },
            { 'diary-check__shower': null },
            { 'diary-check__shower': 'maybe' },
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
            'diary-check__wake-up': null,
            'diary-check__journal': true,
        };
        const morning = diaryChecksOfNote(habits, 'morning', frontmatter).map(({ property }) => property);
        const evening = diaryChecksOfNote(habits, 'evening', frontmatter).map(({ property }) => property);

        expect(morning).toEqual(['diary-check__wake-up']);
        expect(evening).toEqual(['diary-check__journal']);
    });
});
