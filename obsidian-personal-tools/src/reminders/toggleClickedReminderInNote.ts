import { applyReminderUpdateToNote } from './applyReminderUpdateToNote';
import type { IndexedReminder } from './noteReminders';
import { toggleClickedReminderLine } from './toggleClickedReminderLine';

/** Returns the new text of the note, or throws when the line is no longer the reminder in the list. */
export function toggleClickedReminderInNote({ content, entry, event }: {
	content: string;
	entry: Pick<IndexedReminder, 'line' | 'raw'>;
	event: Pick<MouseEvent, 'metaKey' | 'altKey'>;
}): string {
	const { line, raw } = entry;
	const source = content.split('\n')[line];
	const update = source === raw || source === `${raw}\r` ? toggleClickedReminderLine(raw, event) : null;
	if (!update?.ok) {
		throw new Error('The reminder changed in its note. Nothing was written, try again.');
	}
	return applyReminderUpdateToNote({ content, line, update });
}
