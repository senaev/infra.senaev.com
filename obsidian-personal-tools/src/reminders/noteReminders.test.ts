import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readNoteReminders } from './noteReminders';

void describe('readNoteReminders', () => {
	void it('reads the reminders on the given lines and skips the lines that are not one', () => {
		const content = [
			'# Note',
			'- [ ] Open ⏫ 📅 2027-01-01\r',
			'- [?] Unknown status',
			'- [x] Done ✅ 2026-12-01',
			'Plain text',
		].join('\n');

		const reminders = readNoteReminders({ path: 'a.md', content, taskLines: [1, 2, 3, 4, 9] });

		assert.deepEqual(
			reminders.map(({ line, raw, reminder }) => [line, raw, reminder.status, reminder.priority]),
			[
				[1, '- [ ] Open ⏫ 📅 2027-01-01', 'open', 'high'],
				[3, '- [x] Done ✅ 2026-12-01', 'done', 'normal'],
			],
		);
	});
});
