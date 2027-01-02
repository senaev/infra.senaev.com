import { registerHeadingSync } from './headingSync/registerHeadingSync';
import { Plugin } from 'obsidian';
import { registerDailyNoteCreation } from './dailyNote/registerDailyNoteCreation';
import { SenaevSettingTab } from './settings';
import { registerCommands } from './commands';
import { registerDailyNoteWidgets } from './dailyNote/dailyNoteWidgetsManager';
import { registerReminderCheckboxClicks } from './reminders/registerReminderCheckboxClicks';
import { VaultRemindersIndex } from './reminders/vaultRemindersIndex';
import { registerReminderAndMentionCalendars } from './noteCalendar/registerReminderAndMentionCalendars';
import { registerWeekNavbar } from './weekNavbar/registerWeekNavbar';
import type { ValueSignal } from 'senaev-utils/src/utils/ValueSignal/ValueSignal';
import type { VaultSyncStatus } from './sync/describeSyncStatus';
import { registerVaultSync } from './sync/registerVaultSync';

export default class SenaevPersonalTools extends Plugin {
	syncStatus!: ValueSignal<VaultSyncStatus>;

	onload() {
		this.syncStatus = registerVaultSync(this);
		this.addSettingTab(new SenaevSettingTab(this.app, this));

		registerCommands(this);
		registerDailyNoteCreation(this);
		registerHeadingSync(this);
		const index = new VaultRemindersIndex(this);
		const definitions = registerDailyNoteWidgets(this, index);
		registerReminderCheckboxClicks(this);
		registerReminderAndMentionCalendars({ plugin: this, index });
		registerWeekNavbar(this, definitions.checks);
	}
}
