import type { Editor, EditorChange } from 'obsidian';
import { getReminderEndLine } from 'senaev-utils/src/obsidianReminders/getReminderEndLine';
import type { ReminderLineStatusUpdate } from 'senaev-utils/src/obsidianReminders/reminderLine';

export function getReminderEditorChanges({
	editor, line, update,
}: { editor: Editor; line: number; update: Pick<ReminderLineStatusUpdate, 'line' | 'nextOccurrence'> }): EditorChange[] {
	const changes: EditorChange[] = [{
		from: { line, ch: 0 },
		to: { line, ch: editor.getLine(line).length },
		text: update.line,
	}];

	if (update.nextOccurrence !== null) {
		const endLine = getReminderEndLine(editor.getValue(), line + 1) - 1;
		const end = { line: endLine, ch: editor.getLine(endLine).length };
		changes.push({ from: end, to: end, text: `\n${update.nextOccurrence}` });
	}

	return changes;
}
