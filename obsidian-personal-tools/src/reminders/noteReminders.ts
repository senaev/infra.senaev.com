import { parseReminderLine, type ReminderFields } from 'senaev-utils/src/obsidianReminders/reminderLine';

/** A reminder of the vault, where it is and as it is written. */
export interface IndexedReminder {
	readonly path: string;
	/** 0-based, as in the editor. */
	readonly line: number;
	readonly raw: string;
	readonly reminder: ReminderFields;
}

/** A line of a file split at `\n`, without the `\r` of a CRLF line end. */
export function stripCarriageReturn(line: string | undefined): string | undefined {
	return line?.endsWith('\r') ? line.slice(0, -1) : line;
}

/**
 * The reminders of a note: its checkbox list items (`taskLines`, from Obsidian's metadata cache,
 * which leaves out code blocks) that read as reminders. A line that cannot be read is left out.
 */
export function readNoteReminders(
	{ path, content, taskLines }: { path: string; content: string; taskLines: readonly number[] },
): IndexedReminder[] {
	const lines = content.split('\n');
	const reminders: IndexedReminder[] = [];

	for (const line of taskLines) {
		const raw = stripCarriageReturn(lines[line]);
		const parsed = raw === undefined ? null : parseReminderLine(raw);

		if (raw !== undefined && parsed?.ok) {
			reminders.push({ path, line, raw, reminder: parsed.reminder });
		}
	}

	return reminders;
}
