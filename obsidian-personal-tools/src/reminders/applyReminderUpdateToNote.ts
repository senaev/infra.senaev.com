import { getReminderEndLine } from 'senaev-utils/src/obsidianReminders/getReminderEndLine';
import type { ReminderLineStatusUpdate } from 'senaev-utils/src/obsidianReminders/reminderLine';

export function applyReminderUpdateToNote({
	content, line, update,
}: { content: string; line: number; update: ReminderLineStatusUpdate }): string {
	const lines = content.split('\n');
	const originalEnding = lines[line]?.endsWith('\r') ? '\r' : '';
	lines[line] = update.line + originalEnding;

	if (update.nextOccurrence === null) {
		return lines.join('\n');
	}
	const endLine = getReminderEndLine(content, line + 1);
	if (endLine === lines.length) {
		const separator = content.includes('\r\n') ? '\r\n' : '\n';
		return lines.join('\n') + separator + update.nextOccurrence;
	}
	const nextEnding = lines[endLine - 1]?.endsWith('\r') ? '\r' : '';
	lines.splice(endLine, 0, update.nextOccurrence + nextEnding);
	return lines.join('\n');
}
