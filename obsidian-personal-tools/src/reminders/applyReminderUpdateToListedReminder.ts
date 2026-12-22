import type { ReminderLineStatusUpdate } from 'senaev-utils/src/obsidianReminders/reminderLine';
import { applyReminderUpdateToNote } from './applyReminderUpdateToNote';
import type { IndexedReminder } from './noteReminders';

/** Returns the new text of the note, or throws when the line is no longer the reminder in the list. */
export function applyReminderUpdateToListedReminder({ content, entry, update }: {
	content: string;
	entry: Pick<IndexedReminder, 'line' | 'raw'>;
	update: ReminderLineStatusUpdate;
}): string {
	const { line, raw } = entry;
	const source = content.split('\n')[line];
	if (source !== raw && source !== `${raw}\r`) {
		throw new Error('The reminder changed in its note. Nothing was written.');
	}

	return applyReminderUpdateToNote({ content, line, update });
}
