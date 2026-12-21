import { Notice, type Editor, type Plugin } from 'obsidian';
import { getReminderEndLine } from 'senaev-utils/src/obsidianReminders/getReminderEndLine';
import { toggleReminderLineStatus, type ReminderStatus } from 'senaev-utils/src/obsidianReminders/reminderLine';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { formatDailyNoteBasename } from '../dailyNote/dailyNotePath';

function toggleReminderAtCursor(editor: Editor, target: Exclude<ReminderStatus, 'open'>): void {
	const cursor = editor.getCursor();
	const text = editor.getLine(cursor.line);

	try {
		const result = toggleReminderLineStatus({
			line: text,
			target,
			today: formatDailyNoteBasename(new Date()),
		});

		if (result === null) {
			new Notice('The cursor is not on a reminder.');
			return;
		}

		if (!result.ok) {
			new Notice(`The reminder cannot be read: ${result.error}`);
			return;
		}

		const changes = [{
			from: { line: cursor.line, ch: 0 },
			to: { line: cursor.line, ch: text.length },
			text: result.line,
		}];

		if (result.nextOccurrence !== null) {
			// The shared Markdown helper numbers lines from 1.
			const line = getReminderEndLine(editor.getValue(), cursor.line + 1) - 1;
			const end = { line, ch: editor.getLine(line).length };
			changes.push({ from: end, to: end, text: `\n${result.nextOccurrence}` });
		}

		editor.transaction({
			changes,
			selection: { from: { line: cursor.line, ch: Math.min(cursor.ch, result.line.length) } },
		});
	} catch (error) {
		new Notice(stringifyUnknownError(error));
	}
}

export function registerReminderStatusCommands(plugin: Plugin): void {
	plugin.addCommand({
		id: 'toggle-reminder-done',
		name: 'Toggle reminder done',
		editorCallback: (editor) => toggleReminderAtCursor(editor, 'done'),
	});

	plugin.addCommand({
		id: 'toggle-reminder-cancelled',
		name: 'Toggle reminder cancelled',
		editorCallback: (editor) => toggleReminderAtCursor(editor, 'cancelled'),
	});
}
