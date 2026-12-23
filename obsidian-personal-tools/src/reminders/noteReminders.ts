import { parseReminderLine, type ReminderFields } from 'senaev-utils/src/obsidianReminders/reminderLine';

/** A reminder of the vault, where it is and as it is written. */
export interface IndexedReminder {
	readonly path: string;
	/** 0-based, as in the editor. */
	readonly line: number;
	readonly raw: string;
	readonly reminder: ReminderFields;
}

/**
 * The reminders of a note: its checkbox list items (`taskLines`, from Obsidian's metadata cache,
 * which leaves out code blocks) that read as reminders. A line that cannot be read is left out.
 */
export function readNoteReminders(
	{ path, content, taskLines }: { path: string; content: string; taskLines: readonly number[] },
): IndexedReminder[] {
	const lines = content.split(/\r\n?|\n/u);
	const reminders: IndexedReminder[] = [];

	for (const line of taskLines) {
		const raw = lines[line];
		const parsed = raw === undefined ? null : parseReminderLine(raw);

		if (raw !== undefined && parsed?.ok) {
			reminders.push({ path, line, raw, reminder: parsed.reminder });
		}
	}

	return reminders;
}
