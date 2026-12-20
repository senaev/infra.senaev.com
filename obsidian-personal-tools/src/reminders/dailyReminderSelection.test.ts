import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseReminderLine } from 'senaev-utils/src/obsidianReminders/reminderLine';
import { selectDailyReminders } from './dailyReminderSelection';
import type { IndexedReminder } from './noteReminders';

function indexed({ path, line, raw }: Pick<IndexedReminder, 'path' | 'line' | 'raw'>): IndexedReminder {
	const parsed = parseReminderLine(raw);
	assert.ok(parsed?.ok);
	return { path, line, raw, reminder: parsed.reminder };
}

const REMINDERS = [
	indexed({ path: 'b.md', line: 0, raw: '- [ ] Undated normal' }),
	indexed({ path: 'a.md', line: 9, raw: '- [ ] Undated low 🔽' }),
	indexed({ path: 'a.md', line: 3, raw: '- [ ] Due today 📅 2026-12-18' }),
	indexed({ path: 'a.md', line: 1, raw: '- [ ] Due later 🔺 📅 2026-12-20' }),
	indexed({ path: 'z.md', line: 5, raw: '- [ ] Highest 🔺' }),
	indexed({ path: 'a.md', line: 7, raw: '- [x] Done today ✅ 2026-12-18' }),
	indexed({ path: 'a.md', line: 8, raw: '- [-] Skipped yesterday ❌ 2026-12-17' }),
	indexed({ path: 'periodic/day/2026-12-18.md', line: 2, raw: '- [ ] In a daily note' }),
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
