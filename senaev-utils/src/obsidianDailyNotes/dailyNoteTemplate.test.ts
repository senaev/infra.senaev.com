import {
    describe, expect, it,
} from 'vitest';

import {
    dailyDateFromPath,
    dailyNotePath,
    dailyNotePathForRootNote,
    definesDailyNoteContent,
    initializeDailyNote,
    isBlankDailyNote,
    isDailyNotePath,
    renderDailyNote,
} from './dailyNoteTemplate';

const SHOWER = {
    path: 'habits/Shower.md',
    frontmatter: {
        'diary_tracking-check': 'shower',
        'diary_tracking-people': ['senaev'],
        'diary_tracking-section': 'morning',
    },
};

describe('renderDailyNote', () => {
    it('is empty when no note defines a habit or a score', () => {
        const daily = renderDailyNote('2026-08-01', { notes: [] });

        expect(daily).toBe('');
    });

    it('skips conflicting check and score IDs and definitions without people', () => {
        const invalid: string[] = [];
        const daily = renderDailyNote('2026-08-01', {
            notes: [
                SHOWER,
                {
                    path: 'scores/Shower.md',
                    frontmatter: {
                        'diary_tracking-score': 'shower',
                        'diary_tracking-people': ['senaev'],
                    },
                },
                {
                    path: 'scores/Mood.md',
                    frontmatter: { 'diary_tracking-score': 'mood' },
                },
            ],
            onInvalidReminder: (path, property) => {
                invalid.push(`${path}: ${property}`);
            },
        });

        expect(daily).toBe('');
        expect(invalid).toEqual([
            'habits/Shower.md: diary_tracking-check',
            'scores/Mood.md: diary_tracking-people',
            'scores/Shower.md: diary_tracking-score',
        ]);
    });

    it('rejects days that do not exist', () => {
        for (const value of [
            '2026-02-29',
            '1900-02-29',
            '2026-04-31',
            '2026-00-01',
            '2026-13-01',
            '2026-10-00',
            '2026-1-01',
        ]) {
            expect(() => renderDailyNote(value, { notes: [] })).toThrow('Invalid daily note date');
            expect(() => dailyNotePath(value)).toThrow('Invalid daily note date');
        }
    });
});

describe('daily note paths', () => {
    it('maps a day to its note in the daily folder', () => {
        const dailyNotePathResult = dailyNotePath('2026-11-08');

        expect(dailyNotePathResult).toBe('periodic/day/2026-11-08.md');
    });

    it('accepts only direct daily-folder children with real dates', () => {
        const dailyNote = 'periodic/day/2026-10-29.md';
        const dailyDate = dailyDateFromPath(dailyNote);
        const matchesDailyNotePath = isDailyNotePath(dailyNote);

        expect(dailyDate).toBe('2026-10-29');
        expect(matchesDailyNotePath).toBe(true);

        for (const path of [
            '2026-10-29.md',
            'other/2026-10-29.md',
            'periodic/day/nested/2026-10-29.md',
            'periodic/day/2026-02-30.md',
            'periodic/day/2026-10-29.txt',
        ]) {
            const dailyDateFromPathResult = dailyDateFromPath(path);
            const isDailyNote = isDailyNotePath(path);

            expect(dailyDateFromPathResult, path).toBeNull();
            expect(isDailyNote, path).toBe(false);
            const initializeDailyNoteResult = initializeDailyNote(path, '', { notes: [SHOWER] });
            const isBlank = isBlankDailyNote(path, '');

            expect(initializeDailyNoteResult).toBe('');
            expect(isBlank).toBe(false);
        }
    });

    it('maps only date-named vault-root notes to the daily folder', () => {
        const movedNotePath = dailyNotePathForRootNote('2026-11-08.md');

        expect(movedNotePath).toBe('periodic/day/2026-11-08.md');

        for (const path of [
            'periodic/day/2026-11-08.md',
            'other/2026-11-08.md',
            '2026-02-30.md',
            '2026-11-08 2.md',
            '2026-11-08.txt',
            'note.md',
        ]) {
            const dailyNotePathForRootNoteResult = dailyNotePathForRootNote(path);

            expect(dailyNotePathForRootNoteResult, path).toBeNull();
        }
    });
});

describe('initializeDailyNote', () => {
    const path = 'periodic/day/2026-10-29.md';
    const source = { notes: [SHOWER] };

    it('fills blank notes', () => {
        for (const input of [
            '',
            '\n  ',
        ]) {
            const initialized = initializeDailyNote(path, input, source);
            const isBlank = isBlankDailyNote(path, input);

            expect(initialized).toBe('---\ndiary_tracking-senaev-shower:\n---\n');
            expect(isBlank).toBe(true);
        }
    });

    it('never changes a note with text or properties, so a removed property does not come back', () => {
        for (const input of [
            'My diary text',
            '---\n---\n',
            '---\ntags: [daily]\n---\n',
            '---\ntags: [daily]\n---\nExisting entry',
        ]) {
            const initialized = initializeDailyNote(path, input, source);
            const isBlank = isBlankDailyNote(path, input);

            expect(initialized).toBe(input);
            expect(isBlank).toBe(false);
        }
    });
});

describe('properties of a new daily note', () => {
    const notes = [
        {
            path: 'habits/Journal.md',
            frontmatter: {
                'diary_tracking-check': 'journal',
                'diary_tracking-people': ['senaev'],
                'diary_tracking-section': 'evening',
            },
        },
        SHOWER,
        {
            path: 'habits/Old.md',
            frontmatter: {
                'diary_tracking-check': 'old',
                'diary_tracking-people': ['senaev'],
                'diary_tracking-section': 'evening',
                'diary_tracking-schedule': 'FREQ=DAILY;UNTIL=20261212',
            },
        },
        {
            path: 'Calendar.md',
            frontmatter: { 'day-reminder': 'Check the calendar' },
        },
    ];

    it('are the active habits, morning first, and nothing else is in the note', () => {
        const daily = renderDailyNote('2026-12-13', { notes });

        expect(daily).toBe('---\ndiary_tracking-senaev-shower:\ndiary_tracking-senaev-journal:\n---\n');
    });

    it('have each diary score after the habits, in the order of the scores', () => {
        const scores = [
            {
                path: 'scores/Stress.md',
                frontmatter: {
                    'diary_tracking-score': 'stress',
                    'diary_tracking-people': ['senaev'],
                    'diary_tracking-order': 2,
                },
            },
            {
                path: 'scores/Feel.md',
                frontmatter: {
                    'diary_tracking-score': 'how_i_feel',
                    'diary_tracking-people': ['senaev'],
                    'diary_tracking-order': 1,
                },
            },
        ];
        const daily = renderDailyNote('2026-12-13', {
            notes: [
                ...notes,
                ...scores,
            ],
        });
        const scoresOnly = renderDailyNote('2026-12-13', { notes: scores });
        const definesContent = definesDailyNoteContent(scores[0]!.frontmatter);

        expect(daily).toBe('---\ndiary_tracking-senaev-shower:\ndiary_tracking-senaev-journal:\ndiary_tracking-senaev-how_i_feel:\ndiary_tracking-senaev-stress:\n---\n');
        expect(scoresOnly).toBe('---\ndiary_tracking-senaev-how_i_feel:\ndiary_tracking-senaev-stress:\n---\n');
        expect(definesContent).toBe(true);
    });

    it('have a value of each person of a note, the people in the order of the note', () => {
        const daily = renderDailyNote('2026-12-13', {
            notes: [
                {
                    path: 'habits/Walk.md',
                    frontmatter: {
                        'diary_tracking-check': 'walk',
                        'diary_tracking-section': 'day',
                        'diary_tracking-people': [
                            'wife',
                            'senaev',
                        ],
                    },
                },
                {
                    path: 'scores/Feel.md',
                    frontmatter: {
                        'diary_tracking-score': 'how_i_feel',
                        'diary_tracking-people': [
                            'senaev',
                            'wife',
                        ],
                    },
                },
            ],
        });

        expect(daily).toBe('---\ndiary_tracking-wife-walk:\ndiary_tracking-senaev-walk:\ndiary_tracking-senaev-how_i_feel:\ndiary_tracking-wife-how_i_feel:\n---\n');
    });

    it('have a day habit only on the days of its schedule, between morning and evening', () => {
        const withDayHabit = [
            ...notes,
            {
                path: 'Breakfast.md',
                frontmatter: {
                    'diary_tracking-check': 'sunday_breakfast',
                    'diary_tracking-people': ['senaev'],
                    'diary_tracking-section': 'day',
                    'diary_tracking-schedule': 'FREQ=WEEKLY;BYDAY=SU',
                },
            },
        ];
        // 2026-12-13 is a Sunday, 2026-12-14 a Monday.
        const sunday = renderDailyNote('2026-12-13', { notes: withDayHabit });
        const monday = renderDailyNote('2026-12-14', { notes: withDayHabit });

        expect(sunday).toBe('---\ndiary_tracking-senaev-shower:\ndiary_tracking-senaev-sunday_breakfast:\ndiary_tracking-senaev-journal:\n---\n');
        expect(monday).toBe('---\ndiary_tracking-senaev-shower:\ndiary_tracking-senaev-journal:\n---\n');
    });
});
