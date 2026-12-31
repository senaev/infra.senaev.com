import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changesSettingsHere } from './changesSettingsHere';

void test('only a change of the settings on this device needs a restart', () => {
	assert.equal(changesSettingsHere({ type: 'downloaded', path: '.obsidian/hotkeys.json' }), true);
	assert.equal(changesSettingsHere({ type: 'deleted_here', path: '.obsidian/plugins/calendar/main.js' }), true);
	assert.equal(changesSettingsHere({ type: 'downloaded', path: 'folder/note.md' }), false);
	assert.equal(changesSettingsHere({ type: 'uploaded', path: '.obsidian/hotkeys.json' }), false);
	assert.equal(changesSettingsHere({ type: 'synced' }), false);
});
