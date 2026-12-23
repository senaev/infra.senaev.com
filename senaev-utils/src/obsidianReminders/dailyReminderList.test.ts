import {
    describe, expect, test,
} from 'vitest';

import {
    compareReminders, type DailyReminder, isActiveDailyDate, isReminderInDailyNote, isReminderPathExcluded,
} from './dailyReminderList';

const TODAY = '2026-10-17';

const ACTIVE = {
    noteDate: TODAY,
    isTodayOrLater: true,
};

const REMINDER: DailyReminder = {
    path: 'notes/a.md',
    status: 'open',
    priority: 'normal',
    dueDate: null,
    closedDate: null,
};

describe('isActiveDailyDate', () => {
    test('today and the future are active, the past is not', () => {
        const isActiveDailyDateResult = isActiveDailyDate({
            noteDate: TODAY,
            today: TODAY,
        });

        expect(isActiveDailyDateResult).toBe(true);
        const isActiveDailyDateResult2 = isActiveDailyDate({
            noteDate: '2026-10-18',
            today: TODAY,
        });

        expect(isActiveDailyDateResult2).toBe(true);
        const isActiveDailyDateResult3 = isActiveDailyDate({
            noteDate: '2026-10-16',
            today: TODAY,
        });

        expect(isActiveDailyDateResult3).toBe(false);
    });

    test('a note whose name is not a date is active', () => {
        const isActiveDailyDateResult = isActiveDailyDate({
            noteDate: 'Daily note template',
            today: TODAY,
        });

        expect(isActiveDailyDateResult).toBe(true);
    });
});

describe('isReminderInDailyNote', () => {
    test('lists past and current open reminders, not future ones', () => {
        const isReminderInDailyNoteResult2 = isReminderInDailyNote({
            ...REMINDER,
            dueDate: '2026-10-01',
        }, ACTIVE);

        expect(isReminderInDailyNoteResult2).toBe(true);
        const isReminderInDailyNoteResult = isReminderInDailyNote({
            ...REMINDER,
            dueDate: TODAY,
        }, ACTIVE);

        expect(isReminderInDailyNoteResult).toBe(true);
        const isReminderInDailyNoteResult3 = isReminderInDailyNote({
            ...REMINDER,
            dueDate: '2026-10-18',
        }, ACTIVE);

        expect(isReminderInDailyNoteResult3).toBe(false);
    });

    test('lists undated open reminders unless their priority is low or lowest', () => {
        const isReminderInDailyNoteResult = isReminderInDailyNote(REMINDER, ACTIVE);

        expect(isReminderInDailyNoteResult).toBe(true);
        const isReminderInDailyNoteResult2 = isReminderInDailyNote({
            ...REMINDER,
            priority: 'low',
        }, ACTIVE);

        expect(isReminderInDailyNoteResult2).toBe(false);
        const isReminderInDailyNoteResult3 = isReminderInDailyNote({
            ...REMINDER,
            priority: 'lowest',
        }, ACTIVE);

        expect(isReminderInDailyNoteResult3).toBe(false);
    });

    test('an inactive note lists only the reminders closed on its day', () => {
        const past = {
            noteDate: '2026-10-10',
            isTodayOrLater: false,
        };

        const isReminderInDailyNoteResult = isReminderInDailyNote({
            ...REMINDER,
            dueDate: '2026-10-01',
        }, past);

        expect(isReminderInDailyNoteResult).toBe(false);
        const isReminderInDailyNoteResult2 = isReminderInDailyNote({
            ...REMINDER,
            status: 'done',
            closedDate: '2026-10-10',
        }, past);

        expect(isReminderInDailyNoteResult2).toBe(true);
        const isReminderInDailyNoteResult3 = isReminderInDailyNote({
            ...REMINDER,
            status: 'cancelled',
            closedDate: '2026-10-11',
        }, past);

        expect(isReminderInDailyNoteResult3).toBe(false);
    });

    test('lists reminders written in a daily note by the same rules', () => {
        const inDailyNote = {
            ...REMINDER,
            path: 'periodic/day/2026-10-15.md',
        };
        const isOpenListed = isReminderInDailyNote(inDailyNote, ACTIVE);
        const isFutureListed = isReminderInDailyNote({
            ...inDailyNote,
            dueDate: '2026-10-18',
        }, ACTIVE);

        expect(isOpenListed).toBe(true);
        expect(isFutureListed).toBe(false);
    });
});

describe('compareReminders', () => {
    test('sorts by priority, then path, then line', () => {
        const reminders = [
            {
                priority: 'normal' as const,
                path: 'b/x.md',
                line: 2,
            },
            {
                priority: 'normal' as const,
                path: 'a/z.md',
                line: 10,
            },
            {
                priority: 'normal' as const,
                path: 'a/z.md',
                line: 9,
            },
            {
                priority: 'high' as const,
                path: 'z.md',
                line: 1,
            },
        ];

        const mappedItems = reminders.sort(compareReminders).map(({ path, line }) => `${path}:${line}`);

        expect(mappedItems).toEqual([
            'z.md:1',
            'a/z.md:9',
            'a/z.md:10',
            'b/x.md:2',
        ]);
    });
});

describe('isReminderPathExcluded', () => {
    test('excludes dot-folders and the excluded root folders', () => {
        const isReminderPathExcludedResult = isReminderPathExcluded('.obsidian/x.md');

        expect(isReminderPathExcludedResult).toBe(true);
        const isReminderPathExcludedResult2 = isReminderPathExcluded('notes/.trash/x.md');

        expect(isReminderPathExcludedResult2).toBe(true);
        const isReminderPathExcludedResult4 = isReminderPathExcluded('_templates/Daily note template.md');

        expect(isReminderPathExcludedResult4).toBe(true);
        const isReminderPathExcludedResult6 = isReminderPathExcluded('plugins/senaev-personal-tools/README.md');

        expect(isReminderPathExcludedResult6).toBe(true);
        const isReminderPathExcludedResult3 = isReminderPathExcluded('notes/_templates/x.md');

        expect(isReminderPathExcludedResult3).toBe(false);
        const isReminderPathExcludedResult5 = isReminderPathExcluded('@senaev/reminders/reminders_stream.md');

        expect(isReminderPathExcludedResult5).toBe(false);
    });
});
