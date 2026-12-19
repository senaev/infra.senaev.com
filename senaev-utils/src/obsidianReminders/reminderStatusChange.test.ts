import {
    describe, expect, test,
} from 'vitest';

import { getObjectValues } from '../utils/Object/getObjectValues';

import { splitReminderLine } from './reminderLine';
import { applyReminderChanges, changeReminderLineStatus } from './reminderStatusChange';

const TODAY = '2026-12-18';

describe('splitReminderLine', () => {
    test.each([
        '- [ ] Pay the rent 🔺 🔁 every month 📅 2027-01-01',
        '\t\t- [x] Nested #tag ✅ 2026-12-01 ^abc-1',
        '> 1. [-] In a callout ❌ 2026-12-01',
        '- [ ]\tTab after the checkbox',
        '- [ ] ',
    ])('cuts "%s" into parts that join back into it', (line) => {
        const parts = splitReminderLine(line);
        const joined = parts === null ? null : getObjectValues(parts).join('');

        expect(joined).toBe(line);
    });

    test('keeps the fields and tags apart from the description', () => {
        const parts = splitReminderLine('- [ ] Read [[A note]] ⏬ #later 📅 2027-01-01 ^id');

        expect(parts).toEqual({
            beforeStatus: '- [',
            status: ' ',
            afterStatus: '] Read [[A note]]',
            fields: ' ⏬ #later 📅 2027-01-01',
            blockLink: ' ^id',
        });
    });
});

describe('changeReminderLineStatus', () => {
    test('marks a reminder done with the day', () => {
        const lines = changeReminderLineStatus({
            line: '- [ ] Call the bank ⏫ 📅 2026-12-10',
            status: 'done',
            today: TODAY,
        });

        expect(lines).toEqual(['- [x] Call the bank ⏫ 📅 2026-12-10 ✅ 2026-12-18']);
    });

    test('cancels a reminder, keeping its indentation and block link', () => {
        const lines = changeReminderLineStatus({
            line: '\t- [ ] Nested  with two spaces ^id',
            status: 'cancelled',
            today: TODAY,
        });

        expect(lines).toEqual(['\t- [-] Nested  with two spaces ❌ 2026-12-18 ^id']);
    });

    test('reopens a done reminder and removes its day', () => {
        const lines = changeReminderLineStatus({
            line: '- [x] Done once ✅ 2026-12-01',
            status: 'open',
            today: TODAY,
        });

        expect(lines).toEqual(['- [ ] Done once']);
    });

    test('replaces ❌ with ✅ when a cancelled reminder is done', () => {
        const lines = changeReminderLineStatus({
            line: '- [-] Skipped ❌ 2026-12-01',
            status: 'done',
            today: TODAY,
        });

        expect(lines).toEqual(['- [x] Skipped ✅ 2026-12-18']);
    });

    test('adds the next occurrence of a completed recurring reminder below it', () => {
        const lines = changeReminderLineStatus({
            line: '- [ ] Pay the rent 🔺 🔁 every month 📅 2026-12-01 ^rent',
            status: 'done',
            today: TODAY,
        });

        expect(lines).toEqual([
            '- [x] Pay the rent 🔺 🔁 every month 📅 2026-12-01 ✅ 2026-12-18 ^rent',
            '- [ ] Pay the rent 🔺 🔁 every month 📅 2027-01-01',
        ]);
    });

    test.each([
        '📆',
        '🗓\uFE0F',
    ])('preserves the due-date marker %s and removes the old closed dates', (marker) => {
        const lines = changeReminderLineStatus({
            line: `- [-] Review 🔁 every month ${marker}  2026-12-01 ✅\uFE0F 2026-11-30 ❌\uFE0F  2026-12-02 ^review`,
            status: 'done',
            today: TODAY,
        });

        expect(lines).toEqual([
            `- [x] Review 🔁 every month ${marker}  2026-12-01 ✅ 2026-12-18 ^review`,
            `- [ ] Review 🔁 every month ${marker}  2027-01-01`,
        ]);
    });

    test('counts "when done" from today', () => {
        const lines = changeReminderLineStatus({
            line: '- [ ] Review 🔁 every 90 days when done 📅 2026-11-09',
            status: 'done',
            today: TODAY,
        });

        expect(lines?.[1]).toBe('- [ ] Review 🔁 every 90 days when done 📅 2027-03-18');
    });

    test('adds no next occurrence when a recurring reminder is cancelled', () => {
        const lines = changeReminderLineStatus({
            line: '- [ ] Pay the rent 🔁 every month 📅 2026-12-01',
            status: 'cancelled',
            today: TODAY,
        });

        expect(lines).toEqual(['- [-] Pay the rent 🔁 every month 📅 2026-12-01 ❌ 2026-12-18']);
    });

    test('leaves a line with the same status unchanged', () => {
        const line = '- [x] Already done ✅ 2026-12-01';
        const lines = changeReminderLineStatus({
            line,
            status: 'done',
            today: TODAY,
        });

        expect(lines).toEqual([line]);
    });

    test.each([
        'Not a reminder',
        '- [?] Unknown status',
        '- [ ] Bad date 📅 2026-02-30',
    ])('returns null for "%s"', (line) => {
        const lines = changeReminderLineStatus({
            line,
            status: 'done',
            today: TODAY,
        });

        expect(lines).toBeNull();
    });
});

describe('applyReminderChanges', () => {
    const open = {
        status: 'open' as const,
        description: 'Something',
        source: null,
        priority: 'normal' as const,
        date: null,
        closedDate: null,
        recurrence: null,
    };

    test('sets today as the closed day of a newly closed reminder', () => {
        const next = applyReminderChanges({
            current: open,
            changes: { status: 'cancelled' },
            today: TODAY,
        });

        expect(next.closedDate).toBe(TODAY);
    });

    test('clears the closed day of a reopened reminder', () => {
        const next = applyReminderChanges({
            current: {
                ...open,
                status: 'done',
                closedDate: '2026-12-01',
            },
            changes: { status: 'open' },
            today: TODAY,
        });

        expect(next.closedDate).toBeNull();
    });
});
