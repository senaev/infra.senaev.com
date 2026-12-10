import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderDailyNote } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { findHowIFeelLine, parseHowIFeelScore } from './howIFeelScore';

void test('reads only whole scores from 0 to 10', () => {
	assert.equal(parseHowIFeelScore(0), 0);
	assert.equal(parseHowIFeelScore(10), 10);
	assert.equal(parseHowIFeelScore('7'), 7);
	for (const value of [undefined, null, '', ' ', -1, 11, 6.5, 'seven', true, [7]]) {
		assert.equal(parseHowIFeelScore(value), undefined, String(value));
	}
});

void test('puts the selector under the separator before the evening reminders', () => {
	const lines = renderDailyNote('2026-12-10').split('\n');
	const index = findHowIFeelLine(lines);

	assert.ok(index !== undefined);
	assert.equal(lines[index], '---');
	assert.equal(lines[index - 2], '⬆️ Daily Note ⬆️');
});

void test('falls back to the diary marker and skips notes without it', () => {
	assert.equal(findHowIFeelLine(['text', '⬆️ Daily Note ⬆️']), 1);
	assert.equal(findHowIFeelLine(['⬆️ Daily Note ⬆️', '', '- [ ] [[Journal]]']), 0);
	assert.equal(findHowIFeelLine(['just a note', '---']), undefined);
});
