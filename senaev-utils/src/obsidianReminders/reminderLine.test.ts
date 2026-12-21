import {
    describe, expect, test,
} from 'vitest';

import {
    findReminderEditBlocker,
    findReminderFieldsError,
    parseReminderLine,
    serializeReminder,
    toggleReminderLineStatus,
    type ReminderFields,
} from './reminderLine';

const OPEN: ReminderFields = {
    indentation: '',
    blockId: null,
    status: 'open',
    description: '',
    source: null,
    priority: 'normal',
    dueDate: null,
    closedDate: null,
    recurrence: null,
};

function parse(line: string) {
    const result = parseReminderLine(line);

    if (result === null || !result.ok) {
        throw new Error(`Not a valid reminder: ${line}`);
    }

    return result;
}

describe('reminder line formatting', () => {
    test('preserves spaces and tabs before a standard dash and keeps the block link', () => {
        const line = '  \t- [ ] Buy milk ^groceries';
        const parsed = parse(line);
        const serialized = serializeReminder(parsed.reminder);

        expect(parsed.reminder).toEqual({
            ...OPEN,
            description: 'Buy milk',
            indentation: '  \t',
            blockId: 'groceries',
        });
        expect(serialized).toBe(line);
    });
});

describe('toggleReminderLineStatus', () => {
    const today = '2026-12-21';

    test('preserves description, indentation, field order, spacing and the block ID when changing status', () => {
        const line = '  \t-  [x]  Read [[Notes ✅ 2026-12-19]]  📅2026-12-20   ✅ 2026-12-20 ⏫ #reading ^books  \r\n';

        const result = toggleReminderLineStatus({
            line,
            target: 'cancelled',
            today,
        });

        expect(result).toEqual({
            ok: true,
            line: '  \t-  [-]  Read [[Notes ✅ 2026-12-19]]  📅2026-12-20 ⏫ #reading ❌ 2026-12-21 ^books  ',
            occurrence: null,
        });
    });

    test('removes parsed closed dates when reopening and preserves trailing whitespace', () => {
        const line = '- [-] Pay ✅ 2026-12-19 #home ❌2026-12-20  ';

        const result = toggleReminderLineStatus({
            line,
            target: 'cancelled',
            today,
        });

        expect(result).toEqual({
            ok: true,
            line: '- [ ] Pay #home  ',
            occurrence: null,
        });
    });

    test('completing a recurring reminder creates an open occurrence without a block ID', () => {
        const line = '  - [ ] Pay ⏫ 🔁 every week when done 📅 2026-12-19 ^bills';

        const result = toggleReminderLineStatus({
            line,
            target: 'done',
            today,
        });

        expect(result).toEqual({
            ok: true,
            line: '  - [x] Pay ⏫ 🔁 every week when done 📅 2026-12-19 ✅ 2026-12-21 ^bills',
            occurrence: '  - [ ] Pay ⏫ 🔁 every week when done 📅 2026-12-28',
        });
    });

    test('skipping a recurring reminder leaves it on the same due date', () => {
        const line = '- [ ] Pay 🔁 every week 📅 2026-12-19';

        const result = toggleReminderLineStatus({
            line,
            target: 'cancelled',
            today,
        });

        expect(result).toEqual({
            ok: true,
            line: '- [-] Pay 🔁 every week 📅 2026-12-19 ❌ 2026-12-21',
            occurrence: null,
        });
    });
});

// Verbatim lines from the vault, see "Examples from the vault" in
// projects/2026-10-16-16-48-obsidian-reminder-manager-for-mcp/README.md.
const VAULT_EXAMPLES: Array<[string, Partial<ReminderFields>]> = [
    [
        '- [ ] Поставить новое стекло на телефон',
        { description: 'Поставить новое стекло на телефон' },
    ],
    [
        '- [ ] починить дверцу в шкафу на кухне 🌱 Alisa',
        {
            description: 'починить дверцу в шкафу на кухне',
            source: 'Alisa',
        },
    ],
    [
        '- [x] зашить шерстяной носок 🌱 Alisa ✅ 2026-10-10',
        {
            status: 'done',
            description: 'зашить шерстяной носок',
            source: 'Alisa',
            closedDate: '2026-10-10',
        },
    ],
    [
        '- [-] check if new tasks logic works at friday 🌱 Obsidian Tasks 📅 2026-07-17 ❌ 2026-07-11',
        {
            status: 'cancelled',
            description: 'check if new tasks logic works at friday',
            source: 'Obsidian Tasks',
            dueDate: '2026-07-17',
            closedDate: '2026-07-11',
        },
    ],
    [
        '- [ ] Reimburse mobile phone ⏫ 🔁 every month 📅 2026-11-01',
        {
            description: 'Reimburse mobile phone',
            priority: 'high',
            recurrence: 'every month',
            dueDate: '2026-11-01',
        },
    ],
    [
        '- [x] Reimburse kindergarten 🔁 every 3 months 📅 2026-05-01 ✅ 2026-06-25',
        {
            status: 'done',
            description: 'Reimburse kindergarten',
            recurrence: 'every 3 months',
            dueDate: '2026-05-01',
            closedDate: '2026-06-25',
        },
    ],
    [
        '- [ ] Fill the last quarter [[My Career - raw, handwritten via Self Assessments]] 🔁 every 90 days when done 📅 2026-11-09',
        {
            description: 'Fill the last quarter [[My Career - raw, handwritten via Self Assessments]]',
            recurrence: 'every 90 days when done',
            dueDate: '2026-11-09',
        },
    ],
    [
        '- [ ] Read about [[Fix ➕ 2026-01-01]] and [[Done 🏁 delete]]',
        { description: 'Read about [[Fix ➕ 2026-01-01]] and [[Done 🏁 delete]]' },
    ],
];

describe('parseReminderLine', () => {
    test.each(VAULT_EXAMPLES)('%s', (line, fields) => {
        const parsed = parse(line);

        expect(parsed.reminder).toEqual({
            ...OPEN,
            ...fields,
        });
        const serializedReminder = serializeReminder(parsed.reminder);

        expect(serializedReminder).toBe(line);
        const findReminderEditBlockerResult = findReminderEditBlocker(line, parsed);

        expect(findReminderEditBlockerResult).toBeNull();
    });

    test('returns null for a line that is not a reminder', () => {
        const parsedReminderLine2 = parseReminderLine('- ❌ Don\'t need it, will just change the battery');

        expect(parsedReminderLine2).toBeNull();
        const parsedReminderLine = parseReminderLine('Some text');

        expect(parsedReminderLine).toBeNull();
    });

    test.each([
        '\n',
        '\r\n',
        '\r',
    ])('accepts a single reminder with line ending %j', (lineEnding) => {
        const line = '  - [ ] Buy milk 📅 2027-01-01 ^groceries';
        const parsed = parse(`${line}${lineEnding}`);

        expect(parsed.reminder).toMatchObject({
            indentation: '  ',
            description: 'Buy milk',
            dueDate: '2027-01-01',
            blockId: 'groceries',
        });

        const multipleLines = parseReminderLine(`${line}${lineEnding}- [ ] Buy bread`);

        expect(multipleLines).toBeNull();
    });

    test('an invalid due date is an error', () => {
        const parsedReminderLine = parseReminderLine('- [ ] Call mom 📅 2027-03-00');

        expect(parsedReminderLine).toEqual({
            ok: false,
            error: 'invalid due date "2027-03-00"',
        });
    });

    test('an unknown status is an error', () => {
        const parsedReminderLine = parseReminderLine('- [/] In progress');

        expect(parsedReminderLine).toMatchObject({ ok: false });
    });

    test('reads every priority', () => {
        const mappedItems = [
            '🔺',
            '⏫',
            '🔼',
            '🔽',
            '⏬',
        ].map((emoji) => parse(`- [ ] Reminder ${emoji}`).reminder.priority);

        expect(mappedItems).toEqual([
            'highest',
            'high',
            'medium',
            'low',
            'lowest',
        ]);
    });

    test('reads fields in any order and trailing tags, like the Tasks plugin', () => {
        const line = '- [ ] Pay 📅 2026-11-01 ⏫ #money';
        const parsed = parse(line);

        expect(parsed.reminder).toEqual({
            ...OPEN,
            description: 'Pay #money',
            priority: 'high',
            dueDate: '2026-11-01',
        });
        const findReminderEditBlockerResult = findReminderEditBlocker(line, parsed);

        expect(findReminderEditBlockerResult).toMatchObject({ expected: '- [ ] Pay #money ⏫ 📅 2026-11-01' });
    });

    test.each([
        '🛫 2026-11-01',
        '⏳ 2026-11-01',
        '⌛ 2026-11-01',
        '📆 2026-11-01',
        '🗓️ 2026-11-01',
        '➕ 2026-11-01',
        '🏁 delete',
        '⛔ other-reminder',
        '🆔 trip',
    ])('keeps %s in the description', (text) => {
        const line = `- [ ] Plan the trip ${text} 📅 2026-11-05`;
        const parsed = parse(line);

        expect(parsed.reminder).toEqual({
            ...OPEN,
            description: `Plan the trip ${text}`,
            dueDate: '2026-11-05',
        });
        const serialized = serializeReminder(parsed.reminder);

        expect(serialized).toBe(line);
    });

    test('reads indented reminders and requires a top-level reminder for tool edits', () => {
        const line = '\t- [ ] Nested';
        const parsed = parse(line);
        const blocker = findReminderEditBlocker(line, parsed);

        expect(parsed.reminder.description).toBe('Nested');
        expect(blocker?.expected).toBe('- [ ] Nested');
    });

    test.each([
        '* [ ] Asterisk bullet',
        '  + [ ] Plus bullet',
        '1. [ ] Numbered item',
        '1) [ ] Numbered item',
        '> - [ ] Quote',
        '[ ] Checkbox alone',
    ])('requires a dash after the indentation in %s', (line) => {
        const parsed = parseReminderLine(line);

        expect(parsed).toBeNull();
    });

    test('a double space before the source cannot be edited', () => {
        const line = '- [ ] Get a card [[Santander]]  🌱 Obsidian Tasks 📅 2026-10-29';

        const parsed = parse(line);
        const findReminderEditBlockerResult = findReminderEditBlocker(line, parsed);

        expect(findReminderEditBlockerResult).not.toBeNull();
    });

    test('a block link and an uppercase X are read but not editable', () => {
        const linkedLine = '- [ ] Reminder ^abc-1';
        const linkedReminder = parse(linkedLine);
        const linkedBlocker = findReminderEditBlocker(linkedLine, linkedReminder);

        expect(linkedReminder.reminder.blockId).toBe('abc-1');
        expect(linkedBlocker?.expected).toBe('- [ ] Reminder');
        expect(parse('- [X] Reminder ✅ 2026-01-01').reminder.status).toBe('done');
        const parsed = parse('- [X] Reminder ✅ 2026-01-01');
        const findReminderEditBlockerResult = findReminderEditBlocker('- [X] Reminder ✅ 2026-01-01', parsed);

        expect(findReminderEditBlockerResult).not.toBeNull();
    });
});

describe('findReminderFieldsError', () => {
    test('accepts a valid reminder', () => {
        const findReminderFieldsErrorResult = findReminderFieldsError({
            ...OPEN,
            description: 'Buy milk',
            source: 'Agent',
            dueDate: '2026-11-01',
            recurrence: 'every week',
        });

        expect(findReminderFieldsErrorResult).toBeNull();
    });

    test('a description that ends with a field is refused', () => {
        const findReminderFieldsErrorResult = findReminderFieldsError({
            ...OPEN,
            description: 'Buy milk 📅 2026-11-01',
        });

        expect(findReminderFieldsErrorResult).toMatch(/read back/u);
    });

    test('a recurring reminder needs a due date', () => {
        const findReminderFieldsErrorResult = findReminderFieldsError({
            ...OPEN,
            description: 'Water plants',
            recurrence: 'every week',
        });

        expect(findReminderFieldsErrorResult).toBe('A recurring reminder needs a due date');
    });

    test('an invalid recurrence is refused', () => {
        const findReminderFieldsErrorResult = findReminderFieldsError({
            ...OPEN,
            description: 'Water plants',
            recurrence: 'sometimes',
            dueDate: '2026-11-01',
        });

        expect(findReminderFieldsErrorResult).toMatch(/invalid recurrence/u);
    });

    test('an open reminder has no closed date', () => {
        const findReminderFieldsErrorResult = findReminderFieldsError({
            ...OPEN,
            description: 'Reminder',
            closedDate: '2026-11-01',
        });

        expect(findReminderFieldsErrorResult).toMatch(/closedDate/u);
    });
});
