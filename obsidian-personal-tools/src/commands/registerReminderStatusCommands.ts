import { countColumn } from '@codemirror/state';
import { Notice, type Editor, type Plugin } from 'obsidian';
import { toggleReminderLineStatus, type ReminderStatus } from 'senaev-utils/src/obsidianReminders/reminderLine';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { formatDailyNoteBasename } from '../dailyNote/dailyNotePath';

function reminderIndentation(text: string): number {
	const leadingWhitespace = /^[ \t]*/u.exec(text)?.[0] ?? '';
	return countColumn(leadingWhitespace, 4);
}

function endOfReminder(editor: Editor, line: number): number {
	const indentation = reminderIndentation(editor.getLine(line));
	let end = line;

	for (let next = line + 1; next < editor.lineCount(); next++) {
		const text = editor.getLine(next);

		if (text.trim() === '') {
			continue;
		}

		if (reminderIndentation(text) <= indentation) {
			break;
		}

		end = next;
	}

	return end;
}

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

		if (result.occurrence !== null) {
			// Indented content must stay with the completed reminder.
			const line = endOfReminder(editor, cursor.line);
			const end = { line, ch: editor.getLine(line).length };
			changes.push({ from: end, to: end, text: `\n${result.occurrence}` });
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
		name: 'Toggle reminder skipped',
		editorCallback: (editor) => toggleReminderAtCursor(editor, 'cancelled'),
	});
}
