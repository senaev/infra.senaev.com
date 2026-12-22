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
	if (source !== raw && source !== `${raw}\r`) {
		throw new Error('The reminder changed in its note. Nothing was written, try again.');
	}

	const update = toggleClickedReminderLine(raw, event);
	if (!update?.ok) {
		throw new Error('This line is not a reminder.');
	}
	return applyReminderUpdateToNote({ content, line, update });
}
