/** From Sunday, like `Date.getDay` and `Date.getUTCDay`. */
export const WEEKDAYS = [
    'sunday',
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
    'saturday',
] as const;

export type Weekday = (typeof WEEKDAYS)[number];

/** The two letters of the day, as in `BYDAY` of a recurrence rule (RFC 5545): `MO`. */
export function getWeekdayCode(weekday: Weekday): string {
    return weekday.slice(0, 2).toUpperCase();
}
