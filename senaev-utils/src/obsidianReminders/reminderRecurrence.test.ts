import {
    describe, expect, test,
} from 'vitest';

import { getNextRecurrenceDueDate, validateRecurrence } from './reminderRecurrence';

describe('validateRecurrence', () => {
    test.each([
        'every month',
        'every 3 months',
        'every 90 days when done',
        'every week on Monday, Friday',
        'every weekday',
    ])('accepts "%s"', (text) => {
        const validateRecurrenceResult = validateRecurrence(text);

        expect(validateRecurrenceResult).toBeNull();
    });

    test.each([
        'sometimes',
        'every',
        'every month!?',
        '',
    ])('refuses "%s"', (text) => {
        const validateRecurrenceResult = validateRecurrence(text);

        expect(validateRecurrenceResult).not.toBeNull();
    });
});

describe('getNextRecurrenceDueDate', () => {
    test('counts from the date, also when the reminder is completed late', () => {
        const nextRecurrenceDueDate = getNextRecurrenceDueDate({
            recurrence: 'every 3 months',
            date: '2026-05-01',
            completedOn: '2026-06-25',
        });

        expect(nextRecurrenceDueDate).toBe('2026-08-01');
    });

    test('counts from the completion day with "when done"', () => {
        const nextRecurrenceDueDate = getNextRecurrenceDueDate({
            recurrence: 'every 90 days when done',
            date: '2026-11-09',
            completedOn: '2026-11-20',
        });

        expect(nextRecurrenceDueDate).toBe('2027-02-18');
    });

    test('keeps a future date as the base', () => {
        const nextRecurrenceDueDate = getNextRecurrenceDueDate({
            recurrence: 'every week',
            date: '2026-12-01',
            completedOn: '2026-11-01',
        });

        expect(nextRecurrenceDueDate).toBe('2026-12-08');
    });

    test('goes to the end of a shorter month instead of skipping it', () => {
        const nextRecurrenceDueDate2 = getNextRecurrenceDueDate({
            recurrence: 'every month',
            date: '2026-01-31',
            completedOn: '2026-01-31',
        });

        expect(nextRecurrenceDueDate2).toBe('2026-02-28');
        const nextRecurrenceDueDate = getNextRecurrenceDueDate({
            recurrence: 'every year',
            date: '2028-02-29',
            completedOn: '2028-02-29',
        });

        expect(nextRecurrenceDueDate).toBe('2029-02-28');
    });

    test('follows weekdays', () => {
        // 2026-10-16 is a Friday.
        const nextRecurrenceDueDate = getNextRecurrenceDueDate({
            recurrence: 'every weekday',
            date: '2026-10-16',
            completedOn: '2026-10-16',
        });

        expect(nextRecurrenceDueDate).toBe('2026-10-19');
    });
});
