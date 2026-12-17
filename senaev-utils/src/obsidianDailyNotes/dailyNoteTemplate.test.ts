import {
    describe, expect, it,
} from 'vitest';

import {
    dailyDateFromPath,
    dailyNotePath,
    dailyNoteDayChecksLine,
    dailyNotePathForRootNote,
    definesDailyNoteContent,
    initializeDailyNote,
    isDailyNoteDate,
    renderDailyNote,
} from './dailyNoteTemplate';

describe('renderDailyNote', () => {
    it('orders each section independently and schedules reminders on the note date', () => {
        const notes = [
            {
                path: 'wiki/Alpha.md',
                frontmatter: {
                    'morning-reminder': 'Start',
                    'morning-reminder-order': 10,
                    'evening-reminder': 'Finish',
                    'evening-reminder-order': 1,
                },
            },
            {
                path: 'wiki/Beta.md',
                frontmatter: {
                    'morning-reminder': 'Prepare',
                    'morning-reminder-order': 2,
                    'evening-reminder': 'Review',
                    'evening-reminder-order': 2,
                },
            },
            {
                path: 'wiki/Gamma.md',
                frontmatter: {
                    'day-reminder': 'Weekly',
                    'day-reminder-schedule': 'FREQ=WEEKLY;BYDAY=SA',
                },
            },
            {
                path: 'wiki/Delta.md',
                frontmatter: { 'day-reminder': 'Daily' },
            },
        ];
        const saturday = renderDailyNote('2026-08-01', { notes });

        expect(saturday).toContain('[[Beta|Prepare]]\n- [ ] [[Alpha|Start]]');
        expect(saturday).toContain('[[Alpha|Finish]]\n- [ ] [[Beta|Review]]');
        expect(saturday).toContain('[[Delta|Daily]]\n- [ ] [[Gamma|Weekly]]');
        const renderDailyNoteResult = renderDailyNote('2026-08-02', { notes });

        expect(renderDailyNoteResult).not.toContain('Weekly');
        // The Tasks plugin gives each checkbox line to these expressions as `task`.
        const joined = [
            'filter by function window.senaevPersonalTools.filterRemindersForDaily({task, query})',
            'sort by function window.senaevPersonalTools.sortKeyForDaily({task})',
        ].join('\n');

        expect(saturday).toContain(joined);
        expect(saturday).toContain('⬆️ Daily Note ⬆️');
    });

    it('uses short links and keeps paths when another note has the same name', () => {
        const notes = [
            {
                path: 'habits/Cold shower.md',
                frontmatter: { 'morning-reminder': 'Cold shower' },
            },
            {
                path: 'work/Calendar.md',
                frontmatter: { 'day-reminder': 'Check the calendar' },
            },
            {
                path: 'Journal.md',
                frontmatter: { 'evening-reminder': 'Journal' },
            },
        ];
        const notePaths = [
            ...notes.map(({ path }) => path),
            'archive/calendar.md',
            'archive/Journal.md',
        ];
        const daily = renderDailyNote('2026-08-01', {
            notes,
            notePaths,
        });

        expect(daily).toContain('- [ ] [[Cold shower]]\n');
        expect(daily).toContain('- [ ] [[work/Calendar|Check the calendar]]\n');
        expect(daily).toContain('- [ ] [[../../Journal|Journal]]\n');
    });

    it('links reminders to the heading of the note day', () => {
        const notes = [
            {
                path: 'work/Work achievements.md',
                frontmatter: {
                    'day-reminder': 'Work achievements',
                    'day-reminder-heading': '{{day}}',
                },
            },
            {
                path: 'work/Calendar.md',
                frontmatter: {
                    'evening-reminder': 'Review the calendar',
                    'evening-reminder-heading': 'Week of {{ day }}',
                },
            },
        ];
        const daily = renderDailyNote('2026-11-25', {
            notes,
            notePaths: [
                ...notes.map(({ path }) => path),
                'archive/Calendar.md',
            ],
        });

        expect(daily).toContain('- [ ] [[Work achievements#2026-11-25|Work achievements]]\n');
        expect(daily).toContain('- [ ] [[work/Calendar#Week of 2026-11-25|Review the calendar]]\n');
    });

    it('skips and reports reminders with an invalid heading', () => {
        const invalid: string[][] = [];
        const notes = [
            '{{week}}',
            '{{day}}#1',
            '[[{{day}}]]',
            '  ',
            42,
        ].map((heading, index) => {
            return {
                path: `Note ${index}.md`,
                frontmatter: {
                    'day-reminder': `Reminder ${index}`,
                    'day-reminder-heading': heading,
                },
            };
        });
        const daily = renderDailyNote('2026-11-25', {
            notes,
            onInvalidReminder: (path, property) => invalid.push([
                path,
                property,
            ]),
        });

        expect(daily).not.toContain('- [ ]');
        const mappedItems = notes.map(({ path }) => [
            path,
            'day-reminder-heading',
        ]);

        expect(invalid).toEqual(mappedItems);
    });

    it('rejects days that do not exist', () => {
        for (const value of [
            '2024-02-29',
            '2000-02-29',
            '2026-03-29',
            '2026-10-25',
        ]) {
            const isDailyNoteDateResult = isDailyNoteDate(value);

            expect(isDailyNoteDateResult, value).toBe(true);
        }

        for (const value of [
            '2026-02-29',
            '1900-02-29',
            '2026-04-31',
            '2026-00-01',
            '2026-13-01',
            '2026-10-00',
            '2026-1-01',
        ]) {
            const isDailyNoteDateResult = isDailyNoteDate(value);

            expect(isDailyNoteDateResult, value).toBe(false);
            expect(() => renderDailyNote(value)).toThrow('Invalid daily note date');
            expect(() => dailyNotePath(value)).toThrow('Invalid daily note date');
        }
    });

    it('rejects values that are not strings', () => {
        for (const value of [
            undefined,
            null,
            20261218,
            ['2026-12-18'],
            { date: '2026-12-18' },
        ]) {
            const isDailyNoteDateResult = isDailyNoteDate(value);
            const label = JSON.stringify(value);

            expect(isDailyNoteDateResult, label).toBe(false);
        }
    });
});

describe('daily note paths', () => {
    it('maps a day to its note in the daily folder', () => {
        const dailyNotePathResult = dailyNotePath('2026-11-08');

        expect(dailyNotePathResult).toBe('periodic/day/2026-11-08.md');
    });

    it('accepts only direct daily-folder children with real dates', () => {
        const dailyDate = dailyDateFromPath('periodic/day/2026-10-29.md');

        expect(dailyDate).toBe('2026-10-29');

        for (const path of [
            '2026-10-29.md',
            'other/2026-10-29.md',
            'periodic/day/nested/2026-10-29.md',
            'periodic/day/2026-02-30.md',
            'periodic/day/2026-10-29.txt',
        ]) {
            const dailyDateFromPathResult = dailyDateFromPath(path);

            expect(dailyDateFromPathResult, path).toBeNull();
            const initializeDailyNoteResult = initializeDailyNote(path, '');

            expect(initializeDailyNoteResult).toBe('');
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
    const generated = renderDailyNote('2026-10-29');

    it('fills blank notes', () => {
        for (const input of [
            '',
            '\n  ',
        ]) {
            const initializeDailyNoteResult = initializeDailyNote(path, input);

            expect(initializeDailyNoteResult).toBe(generated);
        }
    });

    it('never replaces existing content', () => {
        for (const input of [
            generated,
            generated.replace('- [ ]', '- [x]'),
            'My diary text',
            '<!-- senaev:daily-note-template -->',
        ]) {
            const initializeDailyNoteResult = initializeDailyNote(path, input);

            expect(initializeDailyNoteResult).toBe(input);
        }
    });

    it('keeps frontmatter and fills the body under it', () => {
        const yaml = '---\ntags: [daily]\n---\n';

        const initializeDailyNoteResult2 = initializeDailyNote(path, '---\n---\n');

        expect(initializeDailyNoteResult2).toBe(`---\n---\n\n${generated}`);
        const initializeDailyNoteResult = initializeDailyNote(path, yaml);

        expect(initializeDailyNoteResult).toBe(`${yaml}\n${generated}`);
        const initializeDailyNoteResult3 = initializeDailyNote(path, `${yaml}Existing entry`);

        expect(initializeDailyNoteResult3).toBe(`${yaml}Existing entry`);
    });
});

describe('diary checks in a new daily note', () => {
    const path = 'periodic/day/2026-12-13.md';
    const notes = [
        {
            path: 'habits/Journal.md',
            frontmatter: {
                'evening-reminder': 'Journal',
                diary_check: 'journal',
                'diary_check-section': 'evening',
            },
        },
        {
            path: 'habits/Shower.md',
            frontmatter: {
                'morning-reminder': 'Shower',
                diary_check: 'shower',
                'diary_check-section': 'morning',
            },
        },
        {
            path: 'habits/Old.md',
            frontmatter: {
                'evening-reminder': 'Old',
                diary_check: 'old',
                'diary_check-section': 'evening',
                'diary_check-schedule': 'FREQ=DAILY;UNTIL=20261212',
            },
        },
        {
            path: 'Calendar.md',
            frontmatter: { 'day-reminder': 'Check the calendar' },
        },
    ];

    it('starts with empty properties of the active habits, morning first, instead of their checkboxes', () => {
        const daily = renderDailyNote('2026-12-13', { notes });

        expect(daily).toMatch(/^---\ndiary_check-shower:\ndiary_check-journal:\n---\n\n```tasks\n/u);
        expect(daily).toContain('- [ ] [[Calendar|Check the calendar]]\n');
        expect(daily).not.toContain('Shower');
        expect(daily).not.toContain('Journal');
        expect(daily).not.toContain('Old');
        expect(daily).toMatch(/⬆️ Daily Note ⬆️\n$/u);
    });

    it('keeps an evening section for evening reminders that are not habits', () => {
        const daily = renderDailyNote('2026-12-13', {
            notes: [
                ...notes,
                {
                    path: 'Lights.md',
                    frontmatter: { 'evening-reminder': 'Lights off' },
                },
            ],
        });

        expect(daily).toMatch(/⬆️ Daily Note ⬆️\n\n---\n\n- \[ \] \[\[Lights\|Lights off\]\]\n$/u);
    });

    it('adds the missing habit properties to existing frontmatter', () => {
        const initialized = initializeDailyNote(path, '---\ntags: [daily]\ndiary_check-shower: true\n---\n', { notes });

        expect(initialized).toMatch(/^---\ntags: \[daily\]\ndiary_check-shower: true\ndiary_check-journal:\n---\n\n\n```tasks\n/u);
    });

    it('adds an empty property for each diary score after the habits, in the order of the scores', () => {
        const withScores = [
            ...notes,
            {
                path: 'scores/Stress.md',
                frontmatter: {
                    diary_score: 'stress',
                    'diary_score-order': 2,
                },
            },
            {
                path: 'scores/Feel.md',
                frontmatter: {
                    diary_score: 'how_i_feel',
                    'diary_score-order': 1,
                },
            },
        ];
        const daily = renderDailyNote('2026-12-13', { notes: withScores });
        const scoresOnly = renderDailyNote('2026-12-13', { notes: withScores.slice(notes.length) });

        expect(daily).toMatch(/^---\ndiary_check-shower:\ndiary_check-journal:\ndiary_score-how_i_feel:\ndiary_score-stress:\n---\n/u);
        expect(scoresOnly).toMatch(/^---\ndiary_score-how_i_feel:\ndiary_score-stress:\n---\n/u);
        const definesContent = definesDailyNoteContent(withScores[withScores.length - 1]!.frontmatter);

        expect(definesContent).toBe(true);
    });

    it('adds a day habit only on the days of its schedule, between morning and evening, instead of its checkbox', () => {
        const withDayHabit = [
            ...notes,
            {
                path: 'Breakfast.md',
                frontmatter: {
                    'day-reminder': 'Sunday Breakfast',
                    'day-reminder-schedule': 'FREQ=WEEKLY;BYDAY=SU',
                    diary_check: 'sunday_breakfast',
                    'diary_check-section': 'day',
                    'diary_check-schedule': 'FREQ=WEEKLY;BYDAY=SU',
                },
            },
        ];
        // 2026-12-13 is a Sunday, 2026-12-14 a Monday.
        const sunday = renderDailyNote('2026-12-13', { notes: withDayHabit });
        const monday = renderDailyNote('2026-12-14', { notes: withDayHabit });

        expect(sunday).toMatch(/^---\ndiary_check-shower:\ndiary_check-sunday_breakfast:\ndiary_check-journal:\n---\n/u);
        expect(sunday).not.toContain('Sunday Breakfast');
        expect(monday).toMatch(/^---\ndiary_check-shower:\ndiary_check-journal:\n---\n/u);
        const dayLine = dailyNoteDayChecksLine(sunday);
        const lines = sunday.split('\n');
        const around = lines.slice(dayLine! - 2, dayLine! + 1);

        // Right after the reminders query, where the day reminders were.
        expect(around).toEqual([
            '```',
            '',
            '---',
        ]);
    });

    it('recognizes a quoted habit property in existing frontmatter', () => {
        const initialized = initializeDailyNote(path, '---\n"diary_check-shower": true\n\'diary_check-journal\': false\n---\n', { notes });

        expect(initialized).toMatch(/^---\n"diary_check-shower": true\n'diary_check-journal': false\n---\n\n\n```tasks\n/u);
    });
});

describe('dailyNoteDayChecksLine', () => {
    it('finds the first thematic break of the body, not the frontmatter fences, a heading underline or code', () => {
        const cases = [
            '---\nshower:\n---\n\nText\n\n---\n\nMore\n\n---\n',
            'Text\n\n---\n',
            '---\n---\n---\n',
            'Title\n---\n',
            '---\nshower:\n---\n\nText\n',
            '',
            '```yaml\n\n---\n```\n\n---\n',
            '~~~~\n\n---\n```\n\n---\n~~~~\n',
        ];
        const lines = cases.map((content) => dailyNoteDayChecksLine(content));

        expect(lines).toEqual([
            6,
            2,
            2,
            null,
            null,
            null,
            5,
            null,
        ]);
    });
});
