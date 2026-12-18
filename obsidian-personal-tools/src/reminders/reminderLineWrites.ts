import { App, Editor, Notice, TFile } from 'obsidian';
import { changeReminderLineStatus } from 'senaev-utils/src/obsidianReminders/reminderStatusChange';
import type { ReminderStatus } from 'senaev-utils/src/obsidianReminders/reminderLine';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { formatDailyNoteBasename } from '../dailyNote/dailyNotePath';
import { stripCarriageReturn } from './noteReminders';

/** Today on this device; the daily notes are named after the local day too. */
export function todayReminderDay(): DateString {
	return formatDailyNoteBasename(new Date());
}

/** The status a click on the checkbox of a reminder with `status` gives, as in the Tasks plugin. */
export function clickedStatus(status: ReminderStatus): ReminderStatus {
	return status === 'open' ? 'done' : 'open';
}

/** The status that a toggle command gives: `target`, or open when the reminder has it already. */
export function toggledStatus(status: ReminderStatus, target: Exclude<ReminderStatus, 'open'>): ReminderStatus {
	return status === target ? 'open' : target;
}

/**
 * Replaces line `line` (0-based) of `file` with the lines that `transform` returns for its text. The
 * file is read and written in one `Vault.process`, so a change made meanwhile is not lost. When
 * `transform` throws, nothing is written and the error message is returned.
 */
export async function processReminderLine(
	app: App,
	{ file, line, transform }: { file: TFile; line: number; transform: (text: string) => string[] },
): Promise<string | null> {
	try {
		await app.vault.process(file, (content) => {
			const lines = content.split('\n');
			const text = stripCarriageReturn(lines[line]);

			if (text === undefined) {
				throw new Error('The reminder line is no longer in the note.');
			}

			const lineEnd = text === lines[line] ? '' : '\r';
			lines.splice(line, 1, ...transform(text).map((written) => `${written}${lineEnd}`));

			return lines.join('\n');
		});
	} catch (error) {
		return stringifyUnknownError(error);
	}

	return null;
}


/** Shows `message` when there is one. */
export function showError(message: string | null): void {
	if (message !== null) new Notice(message);
}

/** A `transform` that refuses a line which is not `expected` any more. */
export function expectLine(expected: string, transform: (text: string) => string[]): (text: string) => string[] {
	return (text) => {
		if (text !== expected) {
			throw new Error('The reminder has changed in the meantime. Try again.');
		}

		return transform(text);
	};
}

/** The lines of `text` with the reminder set to `status`; throws when it is not a reminder. */
export function statusChangedLines(text: string, status: ReminderStatus): string[] {
	const lines = changeReminderLineStatus({ line: text, status, today: todayReminderDay() });

	if (lines === null) {
		throw new Error('This line is not a reminder.');
	}

	return lines;
}

/** Replaces line `line` of the editor with `lines`, keeping the cursor on it. */
export function replaceEditorLine(
	{ editor, line, lines }: { editor: Editor; line: number; lines: readonly string[] },
): void {
	const cursor = editor.getCursor();
	const text = editor.getLine(line);

	editor.replaceRange(lines.join('\n'), { line, ch: 0 }, { line, ch: text.length });
	editor.setCursor({ line, ch: Math.min(cursor.ch, lines[0]?.length ?? 0) });
}
