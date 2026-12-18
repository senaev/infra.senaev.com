import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseReminderLine } from 'senaev-utils/src/obsidianReminders/reminderLine';
import { selectDailyReminders } from './dailyReminderSelection';
import type { IndexedReminder } from './noteReminders';

function indexed(path: string, line: number, raw: string): IndexedReminder {
	const parsed = parseReminderLine(raw);
	assert.ok(parsed?.ok);
	return { path, line, raw, reminder: parsed.reminder };
}

const REMINDERS = [
	indexed('b.md', 0, '- [ ] Undated normal'),
	indexed('a.md', 9, '- [ ] Undated low 🔽'),
	indexed('a.md', 3, '- [ ] Due today 📅 2026-12-18'),
	indexed('a.md', 1, '- [ ] Due later 🔺 📅 2026-12-20'),
	indexed('z.md', 5, '- [ ] Highest 🔺'),
	indexed('a.md', 7, '- [x] Done today ✅ 2026-12-18'),
	indexed('a.md', 8, '- [-] Skipped yesterday ❌ 2026-12-17'),
	indexed('periodic/day/2026-12-18.md', 2, '- [ ] In a daily note'),
];

const titles = (reminders: IndexedReminder[]): string[] => reminders.map(({ reminder }) => reminder.description);

void describe('selectDailyReminders', () => {
	void it('lists the open reminders due on the active note, and the ones closed that day, by priority, path, line', () => {
		const selected = selectDailyReminders(REMINDERS, { noteDate: '2026-12-18', isActiveNote: true });

		assert.deepEqual(titles(selected), ['Highest', 'Due today', 'Done today', 'Undated normal']);
	});

	void it('lists only the reminders closed that day on a past note', () => {
		const selected = selectDailyReminders(REMINDERS, { noteDate: '2026-12-17', isActiveNote: false });

		assert.deepEqual(titles(selected), ['Skipped yesterday']);
	});
});
