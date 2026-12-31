import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncVault } from 'senaev-utils/src/obsidianSync/syncVault';
import { createMemorySyncClient } from 'senaev-utils/src/obsidianSync/test-utils/createMemorySyncClient.test-util';
import { createMemorySyncServer } from 'senaev-utils/src/obsidianSync/test-utils/createMemorySyncServer.test-util';
import { readSkippedPaths, skipForbiddenNames } from './skipForbiddenNames';

function createStorage() {
	const items = new Map<string, unknown>();

	return {
		loadLocalStorage: (key: string): unknown => items.get(key) ?? null,
		saveLocalStorage: (key: string, value: unknown) => {
			items.set(key, value);
		},
	};
}

void test('a phone gets everything except the names that it cannot save', async () => {
	const { server } = createMemorySyncServer();
	const mac = createMemorySyncClient();
	const phone = createMemorySyncClient();
	const storage = createStorage();
	const logged: string[] = [];
	const phoneServer = skipForbiddenNames(server, { storage, onSkip: (path) => logged.push(path) });

	mac.edit({ path: 'What?.md', text: 'a', modifiedAt: 1 });
	mac.edit({ path: 'a: b/note.md', text: 'b', modifiedAt: 1 });
	mac.edit({ path: 'Acme Inc./note.md', text: 'c', modifiedAt: 1 });
	await syncVault(mac.device, server);

	assert.deepEqual(await syncVault(phone.device, phoneServer), []);
	assert.deepEqual(phone.getContents(), { 'Acme Inc.': null, 'Acme Inc./note.md': 'c' });

	const skippedPaths = ['What?.md', 'a: b', 'a: b/note.md'];

	assert.deepEqual(readSkippedPaths(storage).sort(), skippedPaths);
	assert.deepEqual(logged.sort(), skippedPaths);
});

void test('a skipped file arrives after it is renamed', async () => {
	const { server } = createMemorySyncServer();
	const mac = createMemorySyncClient();
	const phone = createMemorySyncClient();
	const storage = createStorage();
	const phoneServer = skipForbiddenNames(server, { storage, onSkip: () => undefined });

	mac.edit({ path: 'What?.md', text: 'a', modifiedAt: 1 });
	mac.edit({ path: 'Why?.md', text: 'b', modifiedAt: 1 });
	await syncVault(mac.device, server);
	await syncVault(phone.device, phoneServer);

	mac.remove('What?.md');
	mac.edit({ path: 'What.md', text: 'a', modifiedAt: 1 });
	await syncVault(mac.device, server);
	await syncVault(phone.device, phoneServer);

	assert.deepEqual(phone.getContents(), { 'What.md': 'a' });
	// It was not in the last list of changes.
	assert.deepEqual(readSkippedPaths(storage), ['Why?.md']);
});

void test('after a loss on the server, the skipped paths are collected again', async () => {
	const { server } = createMemorySyncServer();
	const storage = createStorage();

	storage.saveLocalStorage('senaev-sync-skipped-paths', ['Old?.md']);
	await skipForbiddenNames(server, { storage, onSkip: () => undefined }).getChanges({ stateId: 'lost', version: 5 });

	assert.deepEqual(readSkippedPaths(storage), []);
});
