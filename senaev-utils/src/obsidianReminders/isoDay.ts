import type { DateString } from '../types/Time/DateString/DateString';

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function dateStringToUtcDate(day: DateString): Date {
    const match = ISO_DAY.exec(day);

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

export function utcDateToDateString(date: Date): DateString {
    return date.toISOString().slice(0, 10);
}

/** Today in the given time zone, e.g. `Europe/Madrid`. */
export function todayDateString(timeZone: string, now: Date = new Date()): DateString {
    // `en-CA` formats a date as `YYYY-MM-DD`.
    return new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(now);
}
