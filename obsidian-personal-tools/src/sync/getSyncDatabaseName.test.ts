import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getSyncDatabaseName } from './getSyncDatabaseName';

function createStorage() {
	const values = new Map<string, unknown>();

	return {
		loadLocalStorage: (key: string): unknown => values.get(key) ?? null,
		saveLocalStorage: (key: string, value: unknown) => {
			values.set(key, value);
		},
	};
}

void test('each vault keeps its own database name', () => {
	const storage = createStorage();
	const databaseName = getSyncDatabaseName(storage);

	assert.equal(getSyncDatabaseName(storage), databaseName);
	assert.notEqual(getSyncDatabaseName(createStorage()), databaseName);
});
