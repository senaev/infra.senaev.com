import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeSyncAction } from './describeSyncAction';
import { SyncLog, type SyncLogLine } from './SyncLog';

void test('the log keeps the last lines and tells about each new one', () => {
	const log = new SyncLog(2);
	const received: (SyncLogLine | null)[] = [];
	const lines = ['a', 'b', 'c'].map((text, time) => ({ time, text }));

	log.lastLine.subscribe((line) => received.push(line));
	lines.forEach((line) => log.add(line));

	assert.deepEqual(log.getLines(), lines.slice(1));
	assert.deepEqual(received, lines);
});

void test('a conflict tells how it was resolved', () => {
	const path = 'note.md';
	const texts = [
		describeSyncAction({ type: 'conflict_resolved', path, result: { type: 'merged_texts', linesKeptTwice: 0 } }),
		describeSyncAction({ type: 'conflict_resolved', path, result: { type: 'merged_texts', linesKeptTwice: 3 } }),
		describeSyncAction({
			type: 'conflict_resolved',
			path: 'copy.png',
			result: { type: 'conflicted_copy', originalPath: 'image.png' },
		}),
	];

	assert.deepEqual(texts, [
		'🔀 Merged: note.md',
		'🔀 Merged, lines kept twice: 3: note.md',
		'🔀 Saved a copy of image.png: copy.png',
	]);
});
