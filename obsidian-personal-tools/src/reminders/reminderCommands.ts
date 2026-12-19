import { App, Editor, Notice, Plugin, TFile } from 'obsidian';
import { parseReminderLine } from 'senaev-utils/src/obsidianReminders/reminderLine';
import { readReminderLineForEdit, writeEditedReminder } from 'senaev-utils/src/obsidianReminders/reminderLineEdit';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { ReminderModal, type ReminderModalChanges } from './reminderModal';
import {
	expectLine,
	processReminderLine,
	replaceEditorLine,
	showError,
	statusChangedLines,
	todayReminderDay,
	toggledStatus,
} from './reminderLineWrites';

/**
 * Opens the edit window for `text`, a line of a note. `write` gets the new lines once they are valid,
 * and returns an error message when it cannot write them.
 */
function openReminderModal(
	app: App,
	{ text, write }: { text: string; write: (lines: string[]) => string | null | Promise<string | null> },
): void {
	const edit = readReminderLineForEdit(text);

	if ('error' in edit) {
		new Notice(edit.error);
		return;
	}

	new ReminderModal(app, {
		title: edit.isNew ? 'Create reminder' : 'Edit reminder',
		reminder: edit.current,
		save: (changes: ReminderModalChanges) => {
			let lines: string[];

			try {
				lines = writeEditedReminder({ edit, changes, today: todayReminderDay() });
			} catch (error) {
				return stringifyUnknownError(error);
			}

			return write(lines);
		},
	}).open();
}

/** Opens the edit window for the reminder on line `line` (0-based) of `file`, written as `raw`. */
export function editReminderInNote(app: App, { file, line, raw }: { file: TFile; line: number; raw: string }): void {
	openReminderModal(app, {
		text: raw,
		write: (lines) => processReminderLine(app, { file, line, transform: expectLine(raw, () => lines) }),
	});
}

function editReminderAtCursor(app: App, editor: Editor): void {
	const line = editor.getCursor().line;
	const text = editor.getLine(line);

	openReminderModal(app, {
		text,
		write: (lines) => {
			if (editor.getLine(line) !== text) {
				return 'The line has changed in the meantime. Close the window and try again.';
			}

			replaceEditorLine({ editor, line, lines });
			return null;
		},
	});
}

function toggleReminderAtCursor(editor: Editor, target: 'done' | 'cancelled'): void {
	const line = editor.getCursor().line;
	const text = editor.getLine(line);
	const parsed = parseReminderLine(text);

	if (!parsed?.ok) {
		new Notice(parsed === null ? 'The cursor is not on a reminder.' : `The reminder cannot be read: ${parsed.error}`);
		return;
	}

	try {
		const lines = statusChangedLines(text, toggledStatus(parsed.reminder.status, target));
		replaceEditorLine({ editor, line, lines });
	} catch (error) {
		showError(stringifyUnknownError(error));
	}
}

/** The reminder commands; the owner gives them hotkeys in Obsidian. */
export function registerReminderCommands(plugin: Plugin): void {
	plugin.addCommand({
		id: 'create-or-edit-reminder',
		name: 'Create or edit reminder',
		editorCallback: (editor) => editReminderAtCursor(plugin.app, editor),
	});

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
