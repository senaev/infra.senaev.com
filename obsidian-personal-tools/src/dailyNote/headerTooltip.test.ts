import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getHeaderTooltip, getUndesiredWordsReason, getUndoneReasons } from './headerTooltip';

void test('getUndoneReasons counts reminders and names the unmarked checks', () => {
	assert.deepEqual(getUndoneReasons(0, []), []);
	assert.deepEqual(getUndoneReasons(1, []), ['1 unchecked reminder']);
	assert.deepEqual(getUndoneReasons(3, ['Cold shower', 'Call Mom']), [
		'3 unchecked reminders',
		'not marked: Cold shower, Call Mom',
	]);
});

void test('getUndesiredWordsReason quotes each word', () => {
	assert.equal(getUndesiredWordsReason(['sex']), 'mentions "sex"');
	assert.equal(getUndesiredWordsReason(['beer', 'wine']), 'mentions "beer", "wine"');
});

void test('getHeaderTooltip is the day alone, or the day with the reasons', () => {
	assert.equal(getHeaderTooltip('2026-12-17', []), '2026-12-17');
	assert.equal(
		getHeaderTooltip('2026-12-17', ['1 unchecked reminder', 'mentions "sex"']),
		'2026-12-17: 1 unchecked reminder; mentions "sex"',
	);
});
