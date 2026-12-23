import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { parseReminderLine, type ReminderFields } from 'senaev-utils/src/obsidianReminders/reminderLine';
import { applyReminderUpdateToListedReminder } from './applyReminderUpdateToListedReminder';
import { getReminderEditUpdate, type ReminderEditChanges } from './getReminderEditUpdate';

beforeEach(() => mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 22, 12) }));
afterEach(() => mock.timers.reset());

function read(raw: string): ReminderFields {
	const parsed = parseReminderLine(raw);
	assert.ok(parsed?.ok);
	return parsed.reminder;
}

function edit({ raw, changes, content }: { raw: string; changes: Partial<ReminderEditChanges>; content: string }): string {
	const reminder = read(raw);
	return applyReminderUpdateToListedReminder({
		content,
		entry: { line: 1, raw },
		update: getReminderEditUpdate(reminder, { ...reminder, ...changes }),
	});
}

void test('writes the changed fields and keeps the indentation and the block ID', () => {
	const raw = '  - [ ] Pay 📅 2026-12-21 ^bills';

	assert.equal(
		edit({ raw, changes: { description: 'Pay rent', priority: 'high', dueDate: '2027-01-05' }, content: `# Note\n${raw}\n` }),
		'# Note\n  - [ ] Pay rent ⏫ 📅 2027-01-05 ^bills\n',
	);
});

void test('completing a recurring reminder in the window adds its next line', () => {
	const raw = '- [ ] Pay 🔁 every week 📅 2026-12-21';

	assert.equal(
		edit({ raw, changes: { status: 'done' }, content: `# Note\n${raw}\n` }),
		'# Note\n- [x] Pay 🔁 every week 📅 2026-12-21 ✅ 2026-12-22\n- [ ] Pay 🔁 every week 📅 2026-12-28\n',
	);
});

void test('refuses a reminder that is not valid and a line that changed meanwhile', () => {
	const raw = '- [ ] Pay 📅 2026-12-21';

	assert.throws(() => edit({ raw, changes: { description: '' }, content: `# Note\n${raw}\n` }), /"description" must not be empty/u);
	assert.throws(() => edit({ raw, changes: { priority: 'high' }, content: '# Note\n- [x] Pay 📅 2026-12-21\n' }), /changed in its note/u);
});
