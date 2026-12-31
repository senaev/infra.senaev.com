import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemorySyncServer } from 'senaev-utils/src/obsidianSync/test-utils/createMemorySyncServer.test-util';
import { skipSettingsFolder } from './skipSettingsFolder';

void test('the device does not get the settings of Obsidian and paths that do not sync', async () => {
	const { server } = createMemorySyncServer();
	const { lastChange: { stateId } } = await server.getChanges(null);

	for (const path of ['.obsidian', '.obsidian/themes', 'notes', 'node_modules']) {
		await server.write({ path, stateId, replacedVersion: 0, change: { type: 'folder' } });
	}

	const { lastChange, changes } = await skipSettingsFolder(server, '.obsidian').getChanges(null);

	assert.deepEqual(changes.map(({ path }) => path), ['notes']);
	assert.equal(lastChange.version, 4);
});
