import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseArbitraryDueDate } from './parseArbitraryDueDate';

const TODAY = new Date(2026, 11, 18, 12);

for (const [text, expected] of [
	['next week', '2026-12-25'],
	['15th of December', '2027-12-15'],
	['next year', '2027-12-18'],
	['0099-03-05', '0099-03-05'],
	['2026-02-29', null],
	['whenever', null],
] as const) {
	void test(`reads the due date "${text}"`, () => {
		assert.equal(parseArbitraryDueDate(text, TODAY), expected);
	});
}
