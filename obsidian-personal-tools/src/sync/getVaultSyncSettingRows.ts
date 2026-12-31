import type { App, Setting, TextComponent } from 'obsidian';
import { subscribeSignalAndCallWithCurrentValue } from 'senaev-utils/src/utils/Signal/subscribeSignalAndCallWithCurrentValue/subscribeSignalAndCallWithCurrentValue';
import { describeSyncStatus } from './describeSyncStatus';
import type { VaultSync } from './registerVaultSync';
import { readVaultSyncSettings, saveVaultSyncSettings, type VaultSyncSettings } from './vaultSyncSettings';

type SettingRow = {
	name: string;
	desc: string;
	/** Returns what to do when the row disappears. */
	render: (setting: Setting) => VoidFunction;
};

export function getVaultSyncSettingRows(app: App, sync: VaultSync): SettingRow[] {
	const inputs = new Set<TextComponent>();

	function save(changed: Partial<VaultSyncSettings>): void {
		saveVaultSyncSettings(app, { ...readVaultSyncSettings(app), ...changed });
	}

	/** The text cannot be changed while the sync is on. */
	function renderText(setting: Setting, key: 'serverAddress' | 'deviceName'): VoidFunction {
		const settings = readVaultSyncSettings(app);

		setting.addText((text) => {
			inputs.add(text);
			text.setValue(settings[key])
				.setDisabled(settings.isOn)
				.onChange((value) => save({ [key]: value.trim() }));
		});

		return () => inputs.clear();
	}

	return [
		{
			name: 'Sync server',
			desc: 'For example, http://127.0.0.1:8090. Turn the sync off to change it.',
			render: (setting) => renderText(setting, 'serverAddress'),
		},
		{
			name: 'Name of this device',
			desc: 'The server shows it in its logs. Turn the sync off to change it.',
			render: (setting) => renderText(setting, 'deviceName'),
		},
		{
			name: 'Sync this vault',
			desc: 'Only on this device. Do not use it together with Obsidian Sync.',
			render: (setting) => {
				setting.addToggle((toggle) => toggle
					.setValue(readVaultSyncSettings(app).isOn)
					.onChange((isOn) => {
						save({ isOn });
						inputs.forEach((input) => input.setDisabled(isOn));
						sync.restart();
					}));

				return () => undefined;
			},
		},
		{
			name: 'Sync status',
			desc: '',
			render: (setting) => {
				setting.addButton((button) => button.setButtonText('Sync now').onClick(sync.syncNow));

				return subscribeSignalAndCallWithCurrentValue(sync.status, (status) => {
					setting.setDesc(describeSyncStatus(status));
				});
			},
		},
	];
}
