import { Notice, type Editor, type Plugin } from 'obsidian';
import { toggleReminderLineStatus, type ReminderStatus } from 'senaev-utils/src/obsidianReminders/reminderLine';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { formatDailyNoteBasename } from '../dailyNote/dailyNotePath';
import { getReminderEditorChanges } from '../reminders/getReminderEditorChanges';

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

		editor.transaction({
			changes: getReminderEditorChanges({ editor, line: cursor.line, update: result }),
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
