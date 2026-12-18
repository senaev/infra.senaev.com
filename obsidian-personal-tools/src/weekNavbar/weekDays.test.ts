import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDailyNoteBasename } from '../dailyNote/dailyNotePath';
import { formatWeekDayLabel, getWeekDays } from './weekDays';

const days = (date: Date): string[] => getWeekDays(date).map(formatDailyNoteBasename);

const MONDAY_TO_SUNDAY = [
	'2026-12-14',
	'2026-12-15',
	'2026-12-16',
	'2026-12-17',
	'2026-12-18',
	'2026-12-19',
	'2026-12-20',
];

void test('getWeekDays is the week from Monday to Sunday for any day of it', () => {
	assert.deepEqual(days(new Date(2026, 11, 14)), MONDAY_TO_SUNDAY);
	assert.deepEqual(days(new Date(2026, 11, 18, 23, 59)), MONDAY_TO_SUNDAY);
	assert.deepEqual(days(new Date(2026, 11, 20)), MONDAY_TO_SUNDAY);
});

void test('getWeekDays crosses months and years', () => {
	assert.deepEqual(days(new Date(2027, 0, 1)), [
		'2026-12-28',
		'2026-12-29',
		'2026-12-30',
		'2026-12-31',
		'2027-01-01',
		'2027-01-02',
		'2027-01-03',
	]);
});

void test('formatWeekDayLabel is the short weekday and the day of the month', () => {
	assert.equal(formatWeekDayLabel(new Date(2026, 11, 14)), 'Mon 14');
	assert.equal(formatWeekDayLabel(new Date(2026, 11, 20)), 'Sun 20');
});
