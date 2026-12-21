import { Notice, type Plugin } from 'obsidian';
import { findReminderFieldsError, parseReminderLine, serializeReminder } from 'senaev-utils/src/obsidianReminders/reminderLine';
import { applyReminderFieldChanges, createNextReminderOccurrenceOnCompletion } from 'senaev-utils/src/obsidianReminders/reminderStatusChange';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { formatDailyNoteBasename } from '../dailyNote/dailyNotePath';
import { getReminderEditorChanges } from '../reminders/getReminderEditorChanges';
import { ReminderModal } from '../reminders/reminderModal';

function makeOpenReminderLine(text: string): string {
	const indentation = /^[ \t]*/u.exec(text)?.[0] ?? '';
	const description = text.slice(indentation.length).replace(/^(?:[-*+]|\d+[.)])[ \t]+/u, '');
	return `${indentation}- [ ] ${description}`;
}

export function registerEditReminderCommand(plugin: Plugin): void {
	plugin.addCommand({
		id: 'create-or-edit-reminder',
		name: 'Create or edit reminder',
		editorCallback: (editor, view) => {
			const file = view.file;
			const cursor = editor.getCursor();
			const content = editor.getValue();
			const text = editor.getLine(cursor.line);
			const existing = parseReminderLine(text);
			const parsed = existing ?? parseReminderLine(makeOpenReminderLine(text));

			if (parsed === null) {
				new Notice('This line cannot be converted to a reminder.');
				return;
			}
			if (!parsed.ok) {
				new Notice(`The reminder cannot be read: ${parsed.error}`);
				return;
			}

			const current = parsed.reminder;
			new ReminderModal(plugin.app, {
				title: existing === null ? 'Create reminder' : 'Edit reminder',
				reminder: current,
				save: (changes) => {
					if (view.file !== file || view.editor !== editor || editor.getValue() !== content) {
						return 'The note changed. Close this window and reopen the reminder.';
					}

					try {
						const next = applyReminderFieldChanges({ current, changes, today: formatDailyNoteBasename(new Date()) });
						const error = findReminderFieldsError(next);
						if (error !== null) {
							return error;
						}

						const nextOccurrence = createNextReminderOccurrenceOnCompletion(current, next);
						const line = serializeReminder(next);
						editor.transaction({
							changes: getReminderEditorChanges({
								editor,
								line: cursor.line,
								update: { line, nextOccurrence: nextOccurrence === null ? null : serializeReminder(nextOccurrence) },
							}),
							selection: { from: { line: cursor.line, ch: Math.min(cursor.ch, line.length) } },
						});
						return null;
					} catch (error) {
						return stringifyUnknownError(error);
					}
				},
			}).open();
		},
	});
}
