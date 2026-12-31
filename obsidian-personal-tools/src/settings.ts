import {
	App, PluginSettingTab, Setting, type SettingDefinitionItem,
} from 'obsidian';
import SenaevPersonalTools from './main';
import { getVaultSyncSettingRows } from './sync/getVaultSyncSettingRows';

export type SenaevPluginSettings = Record<string, never>;

export const DEFAULT_SETTINGS: SenaevPluginSettings = {};

export class SenaevSettingTab extends PluginSettingTab {
	plugin: SenaevPersonalTools;
	private cleanups: VoidFunction[] = [];

	constructor(app: App, plugin: SenaevPersonalTools) {
		super(app, plugin);
		this.plugin = plugin;
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		return getVaultSyncSettingRows(this.app, this.plugin.vaultSync);
	}

	/** Obsidian before 1.13 renders the tab only through display(). */
	display(): void {
		this.cleanUp();
		this.containerEl.empty();
		this.cleanups = getVaultSyncSettingRows(this.app, this.plugin.vaultSync).map(({ name, desc, render }) => {
			const setting = new Setting(this.containerEl).setName(name).setDesc(desc);

			return render(setting);
		});
	}

	hide(): void {
		this.cleanUp();
		super.hide();
	}

	private cleanUp(): void {
		this.cleanups.forEach((cleanup) => cleanup());
		this.cleanups = [];
	}
}
