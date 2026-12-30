import { type DBSchema, openDB } from 'idb';
import type {
	ClientLastSyncedEntry, ClientSentEntry, ClientSyncState,
} from 'senaev-utils/src/obsidianSync/ClientDevice';
import type { SyncLastHandledChange } from 'senaev-utils/src/obsidianSync/SyncApi';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

const DATABASE_VERSION = 1;
const LAST_HANDLED_CHANGE = 'lastHandledChange';

interface SyncStateSchema extends DBSchema {
	lastSyncedEntries: { key: RelativePath; value: { path: RelativePath; lastSynced: ClientLastSyncedEntry } };
	/** Apart from the entries, because all entries are read at start, and a text only for a merge. */
	lastSyncedTexts: { key: RelativePath; value: string };
	sentEntries: { key: RelativePath; value: { path: RelativePath; sent: ClientSentEntry } };
	device: { key: typeof LAST_HANDLED_CHANGE; value: SyncLastHandledChange };
}

export type OpenedSyncState = {
	syncState: ClientSyncState;
	close: () => void;
};

/** All vaults of a device share one IndexedDB, so each vault needs its own database name. */
export async function openSyncState(databaseName: string): Promise<OpenedSyncState> {
	const database = await openDB<SyncStateSchema>(databaseName, DATABASE_VERSION, {
		upgrade: (newDatabase) => {
			newDatabase.createObjectStore('lastSyncedEntries', { keyPath: 'path' });
			newDatabase.createObjectStore('lastSyncedTexts');
			newDatabase.createObjectStore('sentEntries', { keyPath: 'path' });
			newDatabase.createObjectStore('device');
		},
	});
	const savedLastSyncedEntries = await database.getAll('lastSyncedEntries');
	const savedSentEntries = await database.getAll('sentEntries');
	const lastSyncedEntries = new Map(savedLastSyncedEntries.map(({ path, lastSynced }) => [path, lastSynced]));
	const sentEntries = new Map(savedSentEntries.map(({ path, sent }) => [path, sent]));

	return {
		syncState: {
			readLastHandledChange: async () => await database.get('device', LAST_HANDLED_CHANGE) ?? null,
			writeLastHandledChange: async (change) => {
				await database.put('device', change, LAST_HANDLED_CHANGE);
			},
			readLastSyncedEntries: () => Promise.resolve(new Map(lastSyncedEntries)),
			readLastSyncedText: async (path) => await database.get('lastSyncedTexts', path) ?? null,
			writeLastSyncedEntry: async (path, { text, ...lastSynced }) => {
				const transaction = database.transaction(['lastSyncedEntries', 'lastSyncedTexts', 'sentEntries'], 'readwrite');
				const texts = transaction.objectStore('lastSyncedTexts');

				await Promise.all([
					transaction.objectStore('lastSyncedEntries').put({ path, lastSynced }),
					text === null ? texts.delete(path) : texts.put(text, path),
					transaction.objectStore('sentEntries').delete(path),
					transaction.done,
				]);
				lastSyncedEntries.set(path, lastSynced);
				sentEntries.delete(path);
			},
			readSentEntries: () => Promise.resolve(new Map(sentEntries)),
			writeSentEntry: async (path, sent) => {
				await database.put('sentEntries', { path, sent });
				sentEntries.set(path, sent);
			},
		},
		close: () => database.close(),
	};
}
