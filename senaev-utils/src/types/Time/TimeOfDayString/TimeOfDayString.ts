import { isString } from '../../../utils/String/isString';

/** A time of day as `HH:mm`, from `00:00` to `23:59`; it compares chronologically as a string. */
export type TimeOfDayString = string;

export function isTimeOfDayString(value: unknown): value is TimeOfDayString {
    return isString(value) && /^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(value);
}
