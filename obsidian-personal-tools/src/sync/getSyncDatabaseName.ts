import type { App } from 'obsidian';
import { isString } from 'senaev-utils/src/utils/String/isString';

const DATABASE_KEY = 'senaev-sync-database';

/** All vaults of a device share one IndexedDB, so each vault has its own random name in it. */
export function getSyncDatabaseName(storage: Pick<App, 'loadLocalStorage' | 'saveLocalStorage'>): string {
	const saved: unknown = storage.loadLocalStorage(DATABASE_KEY);

	if (isString(saved)) {
		return saved;
	}

	const databaseName = `senaev-sync-${crypto.randomUUID()}`;

	storage.saveLocalStorage(DATABASE_KEY, databaseName);

	return databaseName;
}
