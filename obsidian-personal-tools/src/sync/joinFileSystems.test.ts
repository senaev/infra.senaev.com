import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isInSettingsFolder } from 'senaev-utils/src/obsidianSync/syncedPaths';
import { syncVault } from 'senaev-utils/src/obsidianSync/syncVault';
import { createMemorySyncClient } from 'senaev-utils/src/obsidianSync/test-utils/createMemorySyncClient.test-util';
import { createMemorySyncServer } from 'senaev-utils/src/obsidianSync/test-utils/createMemorySyncServer.test-util';
import { createMemoryAdapter } from './createMemoryAdapter.test-util';
import { createMemoryVault } from './createMemoryVault.test-util';
import { createSettingsFileSystem } from './createSettingsFileSystem';
import { createVaultFileSystem } from './createVaultFileSystem';
import { joinFileSystems } from './joinFileSystems';

void test('the engine syncs the notes and the settings together', async () => {
	const { server } = createMemorySyncServer();
	const phone = createMemorySyncClient();
	const memoryVault = createMemoryVault();
	const { adapter, edit, getTexts } = createMemoryAdapter();
	const mac = {
		...createMemorySyncClient().device,
		fileSystem: joinFileSystems({
			vault: createVaultFileSystem(memoryVault),
			settings: createSettingsFileSystem({ adapter, settingsFolder: '.obsidian' }),
			isSettingsPath: isInSettingsFolder,
		}),
	};

	phone.edit({ path: 'folder/note.md', text: 'text', modifiedAt: 1 });
	phone.edit({ path: '.obsidian/hotkeys.json', text: '{"a":1}', modifiedAt: 1 });
	phone.edit({ path: '.obsidian/plugins/calendar/main.js', text: 'code', modifiedAt: 1 });
	// The default settings of a new vault.
	edit({ path: '.obsidian/hotkeys.json', text: '{}', modifiedAt: 9 });
	await syncVault(phone.device, server);
	assert.deepEqual(await syncVault(mac, server), []);

	assert.deepEqual(memoryVault.getContents(), { 'folder': null, 'folder/note.md': 'text' });
	assert.deepEqual(getTexts(), {
		'.obsidian/hotkeys.json': '{"a":1}',
		'.obsidian/plugins/calendar/main.js': 'code',
	});

	edit({ path: '.obsidian/hotkeys.json', text: '{"a":2}', modifiedAt: 10 });
	await syncVault(mac, server);
	await syncVault(phone.device, server);

	assert.equal(phone.getContents()['.obsidian/hotkeys.json'], '{"a":2}');
});
