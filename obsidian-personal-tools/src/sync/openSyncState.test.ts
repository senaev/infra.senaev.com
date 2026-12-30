import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ClientLastSyncedEntry, ClientSentEntry } from 'senaev-utils/src/obsidianSync/ClientDevice';
import { syncVault } from 'senaev-utils/src/obsidianSync/syncVault';
import { createMemorySyncClient } from 'senaev-utils/src/obsidianSync/test-utils/createMemorySyncClient.test-util';
import { createMemorySyncServer } from 'senaev-utils/src/obsidianSync/test-utils/createMemorySyncServer.test-util';
import { openSyncState } from './openSyncState';

const LAST_SYNCED: ClientLastSyncedEntry = {
	stateId: 'state',
	version: 3,
	entry: { type: 'file', hash: '00', createdAt: 1, modifiedAt: 2 },
	unsentConflict: null,
};
const SENT: ClientSentEntry = { stateId: 'state', entry: { type: 'deleted' } };

void test('a new state is empty', async () => {
	const { syncState, close } = await openSyncState('new');

	assert.equal(await syncState.readLastHandledChange(), null);
	assert.equal(await syncState.readLastSyncedText('note.md'), null);
	assert.deepEqual(await syncState.readLastSyncedEntries(), new Map());
	assert.deepEqual(await syncState.readSentEntries(), new Map());
	close();
});

void test('keeps everything after a restart, for this vault only', async () => {
	const first = await openSyncState('restart');

	await first.syncState.writeLastHandledChange({ stateId: 'state', version: 5 });
	await first.syncState.writeLastSyncedEntry('note.md', { ...LAST_SYNCED, text: 'text' });
	await first.syncState.writeSentEntry('sent.md', SENT);
	first.close();

	const { syncState, close } = await openSyncState('restart');
	const other = await openSyncState('other vault');

	assert.deepEqual(await syncState.readLastHandledChange(), { stateId: 'state', version: 5 });
	assert.deepEqual(await syncState.readLastSyncedEntries(), new Map([['note.md', LAST_SYNCED]]));
	assert.equal(await syncState.readLastSyncedText('note.md'), 'text');
	assert.deepEqual(await syncState.readSentEntries(), new Map([['sent.md', SENT]]));
	assert.deepEqual(await other.syncState.readLastSyncedEntries(), new Map());
	close();
	other.close();
});

void test('a synced path loses its sent entry and its old text, also after a restart', async () => {
	const first = await openSyncState('synced');

	await first.syncState.writeLastSyncedEntry('note.md', { ...LAST_SYNCED, text: 'old' });
	await first.syncState.writeSentEntry('note.md', SENT);
	await first.syncState.writeLastSyncedEntry('note.md', { ...LAST_SYNCED, version: 4, text: null });
	assert.deepEqual(await first.syncState.readSentEntries(), new Map());
	first.close();

	const { syncState, close } = await openSyncState('synced');

	assert.deepEqual(await syncState.readSentEntries(), new Map());
	assert.equal(await syncState.readLastSyncedText('note.md'), null);
	assert.deepEqual(await syncState.readLastSyncedEntries(), new Map([['note.md', { ...LAST_SYNCED, version: 4 }]]));
	close();
});

void test('later writes do not change the entries that a running sync has read', async () => {
	const { syncState, close } = await openSyncState('running');
	const lastSyncedEntries = await syncState.readLastSyncedEntries();
	const sentEntries = await syncState.readSentEntries();

	await syncState.writeLastSyncedEntry('note.md', { ...LAST_SYNCED, text: null });
	await syncState.writeSentEntry('sent.md', SENT);

	assert.equal(lastSyncedEntries.size, 0);
	assert.equal(sentEntries.size, 0);
	close();
});

void test('after a restart, the device reads and sends only what has changed', async () => {
	const { server } = createMemorySyncServer();
	const { device, edit, takeActions, takeReadPaths } = createMemorySyncClient();
	const first = await openSyncState('engine');

	edit({ path: 'a.md', text: 'a', modifiedAt: 1 });
	edit({ path: 'b.md', text: 'b', modifiedAt: 1 });
	await syncVault({ ...device, syncState: first.syncState }, server);
	first.close();
	takeActions();
	takeReadPaths();

	const { syncState, close } = await openSyncState('engine');

	edit({ path: 'b.md', text: 'new b', modifiedAt: 2 });
	await syncVault({ ...device, syncState }, server);

	const readPaths = new Set(takeReadPaths());

	assert.deepEqual(takeActions(), ['uploaded b.md']);
	assert.deepEqual(readPaths, new Set(['b.md']));
	close();
});
