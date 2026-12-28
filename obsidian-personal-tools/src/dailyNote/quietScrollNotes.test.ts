import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { QUIET_AFTER_WRITE_MS, QuietScrollNotes } from './quietScrollNotes';

const NOTE = 'periodic/day/2026-12-28.md';
const OTHER = 'periodic/day/2026-12-27.md';

/** A promise and the function that settles it, for a write that ends when the test says. */
function pendingWrite(): { write: () => Promise<void>; finish: () => void } {
	let finish = (): void => {};
	const done = new Promise<void>((resolve) => {
		finish = resolve;
	});

	return { write: () => done, finish };
}

void describe('QuietScrollNotes', () => {
	void it('keeps only the written note quiet while the write goes on and for a while after it', async (t) => {
		t.mock.timers.enable({ apis: ['Date'] });
		const notes = new QuietScrollNotes();
		const { write, finish } = pendingWrite();

		const writing = notes.keepQuietDuring(NOTE, write);
		const quietWhileWriting = notes.isQuiet(NOTE);
		const otherWhileWriting = notes.isQuiet(OTHER);
		t.mock.timers.tick(5000);
		finish();
		await writing;
		t.mock.timers.tick(QUIET_AFTER_WRITE_MS - 1);
		const quietAfter = notes.isQuiet(NOTE);
		t.mock.timers.tick(1);
		const quietLater = notes.isQuiet(NOTE);

		assert.deepEqual([quietWhileWriting, otherWhileWriting, quietAfter, quietLater], [true, false, true, false]);
	});

	void it('stays quiet until the last of overlapping writes ends, also when a write fails', async (t) => {
		t.mock.timers.enable({ apis: ['Date'] });
		const notes = new QuietScrollNotes();
		const first = pendingWrite();

		const firstWriting = notes.keepQuietDuring(NOTE, first.write);
		const failing = notes.keepQuietDuring(NOTE, () => Promise.reject(new Error('disk full')));
		await assert.rejects(failing, /disk full/);
		t.mock.timers.tick(QUIET_AFTER_WRITE_MS);
		const quietWithOneLeft = notes.isQuiet(NOTE);
		first.finish();
		await firstWriting;
		t.mock.timers.tick(QUIET_AFTER_WRITE_MS);
		const quietAfterAll = notes.isQuiet(NOTE);

		assert.deepEqual([quietWithOneLeft, quietAfterAll], [true, false]);
	});
});
