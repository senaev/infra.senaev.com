import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ClientFile } from 'senaev-utils/src/obsidianSync/ClientDevice';
import { syncVault } from 'senaev-utils/src/obsidianSync/syncVault';
import { createMemorySyncClient } from 'senaev-utils/src/obsidianSync/test-utils/createMemorySyncClient.test-util';
import { createMemorySyncServer } from 'senaev-utils/src/obsidianSync/test-utils/createMemorySyncServer.test-util';
import { createMemoryVault } from './createMemoryVault.test-util';
import { createVaultFileSystem } from './createVaultFileSystem';

function encode(text: string): Uint8Array {
	return new TextEncoder().encode(text);
}

function createFile(text: string): ClientFile {
	return { content: encode(text), createdAt: 5, modifiedAt: 6 };
}

function createFixture() {
	const memoryVault = createMemoryVault();

	return { ...memoryVault, fileSystem: createVaultFileSystem(memoryVault) };
}

void test('lists only the files and folders that sync', async () => {
	const { fileSystem, edit, addFolder } = createFixture();

	addFolder('notes');
	addFolder('node_modules');
	edit({ path: 'notes/a.md', text: 'a', modifiedAt: 7 });
	edit({ path: 'node_modules/b.md', text: 'b', modifiedAt: 7 });

	assert.deepEqual(await fileSystem.list(), [
		{ type: 'folder', path: 'notes' },
		{ type: 'file', path: 'notes/a.md', createdAt: 1, modifiedAt: 7 },
	]);
});

void test('a file that changes during the reading keeps its old time, so it is read again', async () => {
	const { fileSystem, edit, runAfterNextRead } = createFixture();

	edit({ path: 'note.md', text: 'old', modifiedAt: 7 });
	runAfterNextRead(() => edit({ path: 'note.md', text: 'new', modifiedAt: 8 }));

	const file = await fileSystem.readFile('note.md');

	assert.equal(file?.modifiedAt, 7);
	assert.equal(await fileSystem.readFile('missing.md'), null);
});

void test('a file that the user changes during the comparison is not deleted or replaced', async () => {
	const { fileSystem, edit, getContents, runAfterNextRead } = createFixture();

	edit({ path: 'note.md', text: 'old', modifiedAt: 7 });
	runAfterNextRead(() => edit({ path: 'note.md', text: 'typed by the user', modifiedAt: 8 }));
	assert.equal(await fileSystem.deleteFile('note.md', encode('old')), false);

	edit({ path: 'image.png', text: 'old', modifiedAt: 7 });
	runAfterNextRead(() => edit({ path: 'image.png', text: 'drawn by the user', modifiedAt: 8 }));
	assert.equal(await fileSystem.writeFile('image.png', { replaced: encode('old'), file: createFile('new') }), false);
	assert.deepEqual(getContents(), { 'note.md': 'typed by the user', 'image.png': 'drawn by the user' });
});

for (const path of ['note.md', 'image.png']) {
	void test(`writes ${path} with the times of the server, and only over the expected contents`, async () => {
		const { fileSystem, edit, getContents } = createFixture();

		assert.equal(await fileSystem.writeFile(path, { replaced: null, file: createFile('first') }), true);
		assert.equal(await fileSystem.writeFile(path, { replaced: null, file: createFile('second') }), false);
		assert.equal(await fileSystem.writeFile(path, { replaced: encode('first'), file: createFile('second') }), true);
		assert.deepEqual(await fileSystem.readFile(path), createFile('second'));

		edit({ path, text: 'typed by the user', modifiedAt: 9 });
		assert.equal(await fileSystem.writeFile(path, { replaced: encode('second'), file: createFile('third') }), false);
		assert.equal(await fileSystem.deleteFile(path, encode('second')), false);
		assert.deepEqual(getContents(), { [path]: 'typed by the user' });
		assert.equal(await fileSystem.deleteFile(path, encode('typed by the user')), true);
		assert.equal(await fileSystem.writeFile(path, { replaced: encode('second'), file: createFile('third') }), false);
		assert.deepEqual(getContents(), {});
	});
}

void test('the same name in another letter case is not free', async () => {
	const { fileSystem, edit, addFolder } = createFixture();

	edit({ path: 'Note.md', text: 'text', modifiedAt: 7 });
	addFolder('Folder');

	assert.equal(await fileSystem.writeFile('note.md', { replaced: null, file: createFile('new') }), false);
	assert.equal(await fileSystem.createFolder('folder'), false);
});

void test('deletes a folder only when it is empty', async () => {
	const { fileSystem, edit } = createFixture();

	assert.equal(await fileSystem.createFolder('folder'), true);
	edit({ path: 'folder/note.md', text: 'text', modifiedAt: 7 });
	assert.equal(await fileSystem.deleteFolder('folder'), false);
	assert.equal(await fileSystem.deleteFile('folder/note.md', encode('text')), true);
	assert.equal(await fileSystem.deleteFolder('folder'), true);
	assert.equal(await fileSystem.deleteFolder('folder'), false);
});

void test('a file or a folder that the trash did not take is not deleted', async () => {
	const { fileSystem, edit, addFolder, breakTrash } = createFixture();

	edit({ path: 'note.md', text: 'text', modifiedAt: 7 });
	addFolder('folder');
	breakTrash();

	assert.equal(await fileSystem.deleteFile('note.md', encode('text')), false);
	assert.equal(await fileSystem.deleteFolder('folder'), false);
});

void test('the engine syncs the vault with another device', async () => {
	const { server } = createMemorySyncServer();
	const { fileSystem, edit, addFolder, getContents } = createFixture();
	const phone = createMemorySyncClient();
	const mac = { ...createMemorySyncClient().device, fileSystem };

	addFolder('notes');
	edit({ path: 'notes/a.md', text: 'one\n\ntwo\n\nthree\n', modifiedAt: 7 });
	edit({ path: 'image.png', text: 'image', modifiedAt: 7 });
	await syncVault(mac, server);
	await syncVault(phone.device, server);

	phone.remove('image.png');
	phone.edit({ path: 'notes/a.md', text: 'one\n\ntwo\n\nthree from the phone\n', modifiedAt: 8 });
	phone.edit({ path: 'new/b.md', text: 'b', modifiedAt: 8 });
	edit({ path: 'notes/a.md', text: 'one from the mac\n\ntwo\n\nthree\n', modifiedAt: 9 });
	await syncVault(phone.device, server);
	await syncVault(mac, server);
	await syncVault(phone.device, server);

	assert.deepEqual(getContents(), {
		'notes': null,
		'notes/a.md': 'one from the mac\n\ntwo\n\nthree from the phone\n',
		'new': null,
		'new/b.md': 'b',
	});
	assert.deepEqual(phone.getContents(), getContents());
});
