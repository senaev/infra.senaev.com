import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseReminderDate } from './reminderDate';

// Friday 2026-12-18, at noon.
const TODAY = new Date(2026, 11, 18, 12);

void describe('parseReminderDate', () => {
	for (const [text, expected] of [
		['today', '2026-12-18'],
		['tomorrow', '2026-12-19'],
		['next week', '2026-12-25'],
		['15th of December', '2027-12-15'],
		['next year', '2027-12-18'],
		['monday', '2026-12-21'],
		['1 Jan', '2027-01-01'],
		['2027-03-05', '2027-03-05'],
		['0099-03-05', '0099-03-05'],
	] as const) {
		void it(`reads "${text}"`, () => {
			assert.equal(parseReminderDate(text, TODAY), expected);
		});
	}

	void it('returns null for text that names no day', () => {
		assert.equal(parseReminderDate('whenever', TODAY), null);
	});

	void it('rejects a date in YYYY-MM-DD format when the calendar day is invalid', () => {
		assert.equal(parseReminderDate('2026-02-29', TODAY), null);
	});
});
