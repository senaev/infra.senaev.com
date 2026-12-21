import { registerHeadingSync } from './headingSync/registerHeadingSync';
import { Plugin } from 'obsidian';
import { registerDailyNoteCreation } from './dailyNote/registerDailyNoteCreation';
import {
	DEFAULT_SETTINGS,
	SenaevPluginSettings,
	SenaevSettingTab,
} from './settings';
import { registerCommands } from './commands';
import { registerDailyNoteWidgets } from './dailyNote/dailyNoteWidgetsManager';
import { registerRemindersGlobals } from './reminders/registerRemindersGlobals';
import { registerReminderCheckboxClicks } from './reminders/registerReminderCheckboxClicks';
import { VaultRemindersIndex } from './reminders/vaultRemindersIndex';
import { registerDailyReminderList } from './reminders/registerDailyReminderList';
import { registerReminderAndMentionCalendars } from './noteCalendar/registerReminderAndMentionCalendars';
import { registerWeekNavbar } from './weekNavbar/registerWeekNavbar';

export default class SenaevPersonalTools extends Plugin {
	settings!: SenaevPluginSettings;

	async onload() {
		await this.loadSettings();
		this.addSettingTab(new SenaevSettingTab(this.app, this));

		registerCommands(this);
		registerDailyNoteCreation(this);
		registerHeadingSync(this);
		const definitions = registerDailyNoteWidgets(this);
		registerRemindersGlobals(this);
		registerReminderCheckboxClicks(this);
		const index = new VaultRemindersIndex(this);
		registerReminderAndMentionCalendars({ plugin: this, index });
		registerDailyReminderList({ plugin: this, index });
		registerWeekNavbar(this, definitions.checks);
	}

	async loadSettings() {
		this.settings = Object.assign(
			{},
			DEFAULT_SETTINGS,
			(await this.loadData()) as Partial<SenaevPluginSettings>,
		);
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}
