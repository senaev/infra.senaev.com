import { isString } from '../../../utils/String/isString';
import type { DaysCount } from '../DaysCount';

/** A calendar day as `YYYY-MM-DD`, e.g. `2026-12-18`; it compares chronologically as a string. */
export type DateString = string;

/** The shape of a day, usable inside a larger pattern. */
export const DATE_STRING_PATTERN = /(\d{4})-(\d{2})-(\d{2})/u;

/** Matches the complete string by shape. Use `isDateString` to validate the calendar day. */
export const DATE_STRING = new RegExp(`^${DATE_STRING_PATTERN.source}$`, 'u');

/** A string with a strict `YYYY-MM-DD` of a day that exists, so `2027-03-00` and `2026-02-30` are not. */
export function isDateString(value: unknown): value is DateString {
    if (!isString(value) || !DATE_STRING.test(value)) {
        return false;
    }

    const date = dateStringToUtcDate(value);

    return utcDateToDateString(date) === value;
}

/** The `Date` at midnight UTC of `day`. */
export function dateStringToUtcDate(day: DateString): Date {
    const match = DATE_STRING.exec(day);

    if (match === null) {
        throw new Error(`Not a YYYY-MM-DD day: ${day}`);
    }

    const date = new Date(0);

    // `Date.UTC` maps years 0-99 onto 1900-1999, `setUTCFullYear` does not.
    const year = Number(match[1]);
    const monthIndex = Number(match[2]) - 1;
    const dayOfMonth = Number(match[3]);

    date.setUTCFullYear(year, monthIndex, dayOfMonth);

    return date;
}

/** The day of `date` in UTC. */
export function utcDateToDateString(date: Date): DateString {
    return date.toISOString().slice(0, 10);
}

/** The day `days` days after `day`, or before it when `days` is negative. */
export function shiftDateString(day: DateString, days: DaysCount): DateString {
    const date = dateStringToUtcDate(day);

    date.setUTCDate(date.getUTCDate() + days);

    return utcDateToDateString(date);
}

/** Today in the given time zone, e.g. `Europe/Madrid`. */
export function todayDateString(timeZone: string): DateString {
    const now = new Date();

    // `en-CA` formats a date as `YYYY-MM-DD`.
    return new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(now);
}
