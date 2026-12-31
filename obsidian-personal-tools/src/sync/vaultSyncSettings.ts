import type { App } from 'obsidian';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';

const SETTINGS_KEY = 'senaev-sync-settings';
const DATABASE_KEY = 'senaev-sync-database';

export type VaultSyncSettings = {
	isOn: boolean;
	/** For example `http://127.0.0.1:8090`. */
	serverAddress: string;
	/** The name of this device in the logs of the server. */
	deviceName: string;
};

type LocalStorage = Pick<App, 'loadLocalStorage' | 'saveLocalStorage'>;

/** Not in `data.json`, which syncs to the other devices: each device turns its sync on by itself. */
export function readVaultSyncSettings(storage: LocalStorage): VaultSyncSettings {
	const saved: unknown = storage.loadLocalStorage(SETTINGS_KEY);
	const { isOn, serverAddress, deviceName } = isObject(saved) ? saved : {};

	return {
		isOn: isOn === true,
		serverAddress: isString(serverAddress) ? serverAddress : '',
		deviceName: isString(deviceName) ? deviceName : '',
	};
}

export function saveVaultSyncSettings(storage: LocalStorage, settings: VaultSyncSettings): void {
	storage.saveLocalStorage(SETTINGS_KEY, settings);
}

/** All vaults of a device share one IndexedDB, so each vault has its own random name in it. */
export function getSyncDatabaseName(storage: LocalStorage): string {
	const saved: unknown = storage.loadLocalStorage(DATABASE_KEY);

	if (isString(saved)) {
		return saved;
	}

	const databaseName = `senaev-sync-${crypto.randomUUID()}`;

	storage.saveLocalStorage(DATABASE_KEY, databaseName);

	return databaseName;
}
