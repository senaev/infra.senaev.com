import { type DBSchema, openDB } from 'idb';
import type { UnsignedInteger } from 'senaev-utils/src/types/Number/UnsignedInteger';
import type { SyncLog, SyncLogLine } from './SyncLog';

const DATABASE_VERSION = 1;

interface SyncLogSchema extends DBSchema {
	lines: { key: UnsignedInteger; value: SyncLogLine };
}

/** Adds the lines from before the restart to the log and saves each new one. Returns how to stop. */
export async function keepSyncLog(log: SyncLog, databaseName: string): Promise<VoidFunction> {
	const database = await openDB<SyncLogSchema>(databaseName, DATABASE_VERSION, {
		upgrade: (newDatabase) => {
			newDatabase.createObjectStore('lines', { autoIncrement: true });
		},
	});

	async function save(line: SyncLogLine): Promise<void> {
		const transaction = database.transaction('lines', 'readwrite');
		const key = await transaction.store.add(line);

		await transaction.store.delete(IDBKeyRange.upperBound(key - log.maxLines));
		await transaction.done;
	}

	log.restore(await database.getAll('lines'));

	const unsubscribe = log.lastLine.subscribe((line) => {
		if (line !== null) {
			save(line).catch((error: unknown) => console.error('Could not save a line of the sync log', error));
		}
	});

	return () => {
		unsubscribe();
		// It still finishes the lines that are being saved.
		database.close();
	};
}
