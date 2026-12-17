import { dateStringToUtcDate, utcDateToDateString } from '../../../obsidianReminders/isoDay';
import { isString } from '../../../utils/String/isString';

/** A calendar day as `YYYY-MM-DD`, e.g. `2026-12-18`; it compares chronologically as a string. */
export type DateString = string;

const DATE_STRING = /^\d{4}-\d{2}-\d{2}$/;

/** A string with a strict `YYYY-MM-DD` of a day that exists, so `2027-03-00` and `2026-02-30` are not. */
export function isDateString(value: unknown): value is DateString {
    if (!isString(value) || !DATE_STRING.test(value)) {
        return false;
    }

    const date = dateStringToUtcDate(value);

    return utcDateToDateString(date) === value;
}
