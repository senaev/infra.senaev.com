import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getSyncDatabaseName, readVaultSyncSettings, saveVaultSyncSettings } from './vaultSyncSettings';

function createStorage(saved: Record<string, unknown>) {
	const values = new Map(Object.entries(saved));

	return {
		loadLocalStorage: (key: string): unknown => values.get(key) ?? null,
		saveLocalStorage: (key: string, value: unknown) => {
			values.set(key, value);
		},
	};
}

void test('the sync is off until the user turns it on', () => {
	const storage = createStorage({});
	const damagedStorage = createStorage({ 'senaev-sync-settings': { isOn: 'yes', serverAddress: 1 } });
	const off = { isOn: false, serverAddress: '', deviceName: '' };
	const on = { isOn: true, serverAddress: 'http://127.0.0.1:8090', deviceName: 'mac' };

	assert.deepEqual(readVaultSyncSettings(storage), off);
	assert.deepEqual(readVaultSyncSettings(damagedStorage), off);

	saveVaultSyncSettings(storage, on);
	assert.deepEqual(readVaultSyncSettings(storage), on);
});

void test('each vault keeps its own database name', () => {
	const storage = createStorage({});
	const databaseName = getSyncDatabaseName(storage);

	assert.equal(getSyncDatabaseName(storage), databaseName);
	assert.notEqual(getSyncDatabaseName(createStorage({})), databaseName);
});
