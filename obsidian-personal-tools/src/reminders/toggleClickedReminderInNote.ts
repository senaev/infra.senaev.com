import { applyReminderUpdateToListedReminder } from './applyReminderUpdateToListedReminder';
import type { IndexedReminder } from './noteReminders';
import { toggleClickedReminderLine } from './toggleClickedReminderLine';

export function toggleClickedReminderInNote({ content, entry, event }: {
	content: string;
	entry: Pick<IndexedReminder, 'line' | 'raw'>;
	event: Pick<MouseEvent, 'metaKey' | 'altKey'>;
}): string {
	const update = toggleClickedReminderLine(entry.raw, event);
	if (!update?.ok) {
		throw new Error('This line is not a reminder.');
	}

	return applyReminderUpdateToListedReminder({ content, entry, update });
}
