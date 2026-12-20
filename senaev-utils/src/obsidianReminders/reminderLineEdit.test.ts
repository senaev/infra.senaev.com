import {
    describe, expect, test,
} from 'vitest';

import {
    readReminderLineForEdit, writeEditedReminder, type ReminderLineForEdit,
} from './reminderLineEdit';

const TODAY = '2026-12-18';

function readEditable(line: string): ReminderLineForEdit {
    const edit = readReminderLineForEdit(line);

    if ('error' in edit) {
        throw new Error(edit.error);
    }

    return edit;
}

describe('readReminderLineForEdit', () => {
    test('reads a reminder with its indentation and block link', () => {
        const edit = readReminderLineForEdit('\t- [ ] Pay ⏫ 📅 2027-01-01 ^id');

        expect(edit).toEqual({
            indentation: '\t',
            current: {
                status: 'open',
                description: 'Pay',
                source: null,
                priority: 'high',
                date: '2027-01-01',
                closedDate: null,
                recurrence: null,
            },
            blockLink: ' ^id',
            isNew: false,
        });
    });

    test.each([
        {
            line: 'Buy milk',
            indentation: '',
            description: 'Buy milk',
        },
        {
            line: '  * Buy milk',
            indentation: '  ',
            description: 'Buy milk',
        },
        {
            line: '\t',
            indentation: '\t',
            description: '',
        },
    ])('makes a new reminder of "$line"', ({
        line,
        indentation,
        description,
    }) => {
        const edit = readEditable(line);

        expect(edit.isNew).toBe(true);
        expect(edit.indentation).toBe(indentation);
        expect(edit.current.description).toBe(description);
    });

    test('keeps unused Tasks markers in the description', () => {
        const line = '- [ ] Plan the trip 🛫 2027-01-01 📆 2027-01-02 📅 2027-01-03';
        const edit = readEditable(line);

        expect(edit.current.description).toBe('Plan the trip 🛫 2027-01-01 📆 2027-01-02');
        expect(edit.current.date).toBe('2027-01-03');
        const lines = writeEditedReminder({
            edit,
            changes: {},
            today: TODAY,
        });

        expect(lines).toEqual([line]);
    });

    test('refuses a reminder that cannot be read', () => {
        const edit = readReminderLineForEdit('- [?] Odd status');

        expect(edit).toHaveProperty('error');
    });
});

describe('writeEditedReminder', () => {
    test('writes the changed fields in the order of the Tasks plugin', () => {
        const lines = writeEditedReminder({
            edit: readEditable('\t- [ ] Pay 🌱 Agent ^id'),
            changes: {
                priority: 'highest',
                date: '2027-01-01',
                recurrence: 'every month',
            },
            today: TODAY,
        });

        expect(lines).toEqual(['\t- [ ] Pay 🌱 Agent 🔺 🔁 every month 📅 2027-01-01 ^id']);
    });

    test('creates a reminder using the indentation of an existing list item', () => {
        const lines = writeEditedReminder({
            edit: readEditable('  * Buy milk'),
            changes: {},
            today: TODAY,
        });

        expect(lines).toEqual(['  - [ ] Buy milk']);
    });

    test('completes a recurring reminder and adds the next one', () => {
        const lines = writeEditedReminder({
            edit: readEditable('\t- [ ] Pay 🔁 every month 📅 2026-12-01 ^id'),
            changes: { status: 'done' },
            today: TODAY,
        });

        expect(lines).toEqual([
            '\t- [x] Pay 🔁 every month 📅 2026-12-01 ✅ 2026-12-18 ^id',
            '\t- [ ] Pay 🔁 every month 📅 2027-01-01',
        ]);
    });

    test('refuses an empty description', () => {
        expect(() => writeEditedReminder({
            edit: readEditable(''),
            changes: {},
            today: TODAY,
        })).toThrow('"description"');
    });
});
