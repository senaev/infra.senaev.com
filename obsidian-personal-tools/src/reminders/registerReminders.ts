import type { Plugin } from 'obsidian';
import { registerCheckboxClicks } from './checkboxClicks';
import { registerDailyReminderList } from './registerDailyReminderList';
import { registerReminderCommands } from './reminderCommands';
import { ReminderIndex } from './reminderIndex';

/**
 * Reminders without the Tasks plugin: the index of the vault's reminders, checkbox clicks that close
 * and reopen them, the create/edit and toggle commands, and the reminder list of daily notes.
 */
export function registerReminders(plugin: Plugin): ReminderIndex {
	const index = new ReminderIndex(plugin);
	index.register();
	registerCheckboxClicks(plugin);
	registerReminderCommands(plugin);
	registerDailyReminderList(plugin, index);
	return index;
}
