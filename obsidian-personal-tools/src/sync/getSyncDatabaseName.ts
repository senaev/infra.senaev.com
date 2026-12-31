import type { App } from 'obsidian';
import { isString } from 'senaev-utils/src/utils/String/isString';

/** The databases under the key without `-2` are from before the sync of the settings, so they miss the changes there. */
const DATABASE_KEY = 'senaev-sync-database-2';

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
