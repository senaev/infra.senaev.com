import { toggleReminderLineStatus } from 'senaev-utils/src/obsidianReminders/reminderLine';
import { formatDailyNoteBasename } from '../dailyNote/dailyNotePath';

export function toggleClickedReminderLine(line: string, event: Pick<MouseEvent, 'metaKey' | 'altKey'>): ReturnType<typeof toggleReminderLineStatus> {
	return toggleReminderLineStatus({
		line,
		target: event.metaKey || event.altKey ? 'cancelled' : undefined,
		today: formatDailyNoteBasename(new Date()),
	});
}
