import assert from 'node:assert/strict';
import { test } from 'node:test';
import { headerTooltip, undesiredWordsReason, undoneReasons } from './headerTooltip';

void test('undoneReasons counts reminders and names the unmarked checks', () => {
	assert.deepEqual(undoneReasons(0, []), []);
	assert.deepEqual(undoneReasons(1, []), ['1 unchecked reminder']);
	assert.deepEqual(undoneReasons(3, ['Cold shower', 'Call Mom']), [
		'3 unchecked reminders',
		'not marked: Cold shower, Call Mom',
	]);
});

void test('undesiredWordsReason quotes each word', () => {
	assert.equal(undesiredWordsReason(['sex']), 'mentions "sex"');
	assert.equal(undesiredWordsReason(['beer', 'wine']), 'mentions "beer", "wine"');
});

void test('headerTooltip is the day alone, or the day with the reasons', () => {
	assert.equal(headerTooltip('2026-12-17', []), '2026-12-17');
	assert.equal(
		headerTooltip('2026-12-17', ['1 unchecked reminder', 'mentions "sex"']),
		'2026-12-17: 1 unchecked reminder; mentions "sex"',
	);
});
