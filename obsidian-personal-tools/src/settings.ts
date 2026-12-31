import {
	App, PluginSettingTab, Setting, type SettingDefinitionItem,
} from 'obsidian';
import { subscribeSignalAndCallWithCurrentValue } from 'senaev-utils/src/utils/Signal/subscribeSignalAndCallWithCurrentValue/subscribeSignalAndCallWithCurrentValue';
import SenaevPersonalTools from './main';
import { describeSyncStatus } from './sync/describeSyncStatus';

export type SenaevPluginSettings = Record<string, never>;

export const DEFAULT_SETTINGS: SenaevPluginSettings = {};

const SYNC_STATUS_NAME = 'Sync status';

/** It has no settings, only the status of the sync, because a phone has no status bar. */
export class SenaevSettingTab extends PluginSettingTab {
	plugin: SenaevPersonalTools;
	private unsubscribe: VoidFunction = () => undefined;

	constructor(app: App, plugin: SenaevPersonalTools) {
		super(app, plugin);
		this.plugin = plugin;
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		return [{
			name: SYNC_STATUS_NAME,
			render: (setting) => this.showSyncStatus(setting),
		}];
	}

	/** Obsidian before 1.13 renders the tab only through display(). */
	display(): void {
		this.unsubscribe();
		this.containerEl.empty();
		this.unsubscribe = this.showSyncStatus(new Setting(this.containerEl).setName(SYNC_STATUS_NAME));
	}

	hide(): void {
		this.unsubscribe();
		super.hide();
	}

	private showSyncStatus(setting: Setting): VoidFunction {
		return subscribeSignalAndCallWithCurrentValue(this.plugin.syncStatus, (status) => {
			setting.setDesc(describeSyncStatus(status));
		});
	}
}
