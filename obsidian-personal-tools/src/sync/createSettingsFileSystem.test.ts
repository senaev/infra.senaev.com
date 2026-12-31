import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncVault } from 'senaev-utils/src/obsidianSync/syncVault';
import { createMemorySyncClient } from 'senaev-utils/src/obsidianSync/test-utils/createMemorySyncClient.test-util';
import { createMemorySyncServer } from 'senaev-utils/src/obsidianSync/test-utils/createMemorySyncServer.test-util';
import { createMemoryAdapter } from './createMemoryAdapter.test-util';
import { createSettingsFileSystem } from './createSettingsFileSystem';

const HOTKEYS = '.obsidian/hotkeys.json';
const PLUGIN = '.obsidian/plugins/calendar';

function encode(text: string): Uint8Array {
	return new TextEncoder().encode(text);
}

function createFixture() {
	const memory = createMemoryAdapter();

	return {
		...memory,
		fileSystem: createSettingsFileSystem({ adapter: memory.adapter, settingsFolder: '.obsidian' }),
	};
}

void test('lists only the settings that sync', async () => {
	const { fileSystem, edit } = createFixture();

	edit({ path: HOTKEYS, text: '{}', modifiedAt: 7 });
	edit({ path: '.obsidian/workspace.json', text: '{}', modifiedAt: 7 });
	edit({ path: `${PLUGIN}/main.js`, text: 'code', modifiedAt: 8 });
	edit({ path: `${PLUGIN}/cache/a.json`, text: '{}', modifiedAt: 8 });
	edit({ path: '.obsidian/plugins/senaev-personal-tools/main.js', text: 'code', modifiedAt: 8 });
	edit({ path: 'note.md', text: 'text', modifiedAt: 8 });

	assert.deepEqual(await fileSystem.list(), [
		{ type: 'folder', path: '.obsidian' },
		{ type: 'file', path: HOTKEYS, createdAt: 1, modifiedAt: 7 },
		{ type: 'folder', path: '.obsidian/plugins' },
		{ type: 'folder', path: PLUGIN },
		{ type: 'file', path: `${PLUGIN}/main.js`, createdAt: 1, modifiedAt: 8 },
	]);
});

void test('writes and deletes a file only over the expected contents', async () => {
	const { fileSystem, edit, getTexts } = createFixture();
	const file = { content: encode('new'), createdAt: 5, modifiedAt: 6 };

	assert.equal(await fileSystem.writeFile(HOTKEYS, { replaced: encode('old'), file }), false);
	assert.equal(await fileSystem.writeFile(HOTKEYS, { replaced: null, file }), true);
	assert.deepEqual(await fileSystem.readFile(HOTKEYS), file);
	assert.equal(await fileSystem.writeFile(HOTKEYS, { replaced: null, file }), false);

	edit({ path: HOTKEYS, text: 'by the user', modifiedAt: 7 });
	assert.equal(await fileSystem.writeFile(HOTKEYS, { replaced: encode('new'), file }), false);
	assert.equal(await fileSystem.deleteFile(HOTKEYS, encode('new')), false);
	assert.deepEqual(getTexts(), { [HOTKEYS]: 'by the user' });
	assert.equal(await fileSystem.deleteFile(HOTKEYS, encode('by the user')), true);
	assert.equal(await fileSystem.readFile(HOTKEYS), null);
});

void test('a file that changes during the comparison is not replaced or deleted', async () => {
	const { adapter, edit, getTexts } = createFixture();
	const fileSystem = createSettingsFileSystem({
		adapter: {
			...adapter,
			readBinary: async (path) => {
				const content = await adapter.readBinary(path);

				edit({ path, text: 'new', modifiedAt: 8 });

				return content;
			},
		},
		settingsFolder: '.obsidian',
	});
	const file = { content: encode('from the server'), createdAt: 5, modifiedAt: 6 };

	edit({ path: HOTKEYS, text: 'old', modifiedAt: 7 });
	assert.equal(await fileSystem.writeFile(HOTKEYS, { replaced: encode('old'), file }), false);

	edit({ path: HOTKEYS, text: 'old', modifiedAt: 7 });
	assert.equal(await fileSystem.deleteFile(HOTKEYS, encode('old')), false);
	assert.deepEqual(getTexts(), { [HOTKEYS]: 'new' });
});

void test('deletes the folder of a plugin with the files that do not sync, but not with the others', async () => {
	const { fileSystem, edit, hasPath } = createFixture();

	edit({ path: `${PLUGIN}/main.js`, text: 'code', modifiedAt: 7 });
	edit({ path: `${PLUGIN}/cache/a.json`, text: '{}', modifiedAt: 7 });

	assert.equal(await fileSystem.deleteFolder(PLUGIN), false);
	assert.equal(await fileSystem.deleteFile(`${PLUGIN}/main.js`, encode('code')), true);
	assert.equal(await fileSystem.deleteFolder('.obsidian/plugins'), false);
	assert.equal(await fileSystem.deleteFolder(PLUGIN), true);
	assert.equal(hasPath(`${PLUGIN}/cache/a.json`), false);
	assert.equal(await fileSystem.deleteFolder('.obsidian/plugins'), true);
	assert.equal(await fileSystem.deleteFolder('.obsidian/plugins'), false);
});

void test('the engine syncs the settings with another device', async () => {
	const { server } = createMemorySyncServer();
	const { fileSystem, edit, getTexts } = createFixture();
	const phone = createMemorySyncClient();
	const mac = { ...createMemorySyncClient().device, fileSystem };

	edit({ path: HOTKEYS, text: '{"a":1}', modifiedAt: 7 });
	edit({ path: `${PLUGIN}/main.js`, text: 'code', modifiedAt: 7 });
	await syncVault(mac, server);
	await syncVault(phone.device, server);

	phone.remove(PLUGIN);
	phone.edit({ path: '.obsidian/themes/Minimal/theme.css', text: 'css', modifiedAt: 8 });
	phone.edit({ path: HOTKEYS, text: '{"a":1,"phone":2}', modifiedAt: 8 });
	edit({ path: HOTKEYS, text: '{"a":1,"mac":3}', modifiedAt: 9 });
	await syncVault(phone.device, server);
	assert.deepEqual(await syncVault(mac, server), []);

	const { [HOTKEYS]: hotkeys = '', ...others } = getTexts();

	assert.deepEqual(JSON.parse(hotkeys), { a: 1, phone: 2, mac: 3 });
	assert.deepEqual(others, { '.obsidian/themes/Minimal/theme.css': 'css' });
});
