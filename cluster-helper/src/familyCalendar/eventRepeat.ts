import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { formatDateInTimeZone } from 'senaev-utils/src/utils/Date/formatDateInTimeZone/formatDateInTimeZone';
import { getObjectKeys } from 'senaev-utils/src/utils/Object/getObjectKeys/getObjectKeys';

const FREQUENCIES = {
    day: 'DAILY',
    week: 'WEEKLY',
    month: 'MONTHLY',
    year: 'YEARLY',
};

export type RepeatPeriod = keyof typeof FREQUENCIES;

export const REPEAT_PERIODS = getObjectKeys(FREQUENCIES);

/** From Sunday, like `Date.getUTCDay`. */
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

/** The simplified form of the rule of a repeating event, for the MCP tools. */
export type EventRepeat = {
    every: RepeatPeriod;
    interval: PositiveInteger;
    /** Only for `week`. Empty is the weekday of the first day. */
    weekdays: Weekday[];
    /** The last day, included. `null` is forever. */
    until: DateString | null;
};

/** The end of the day as a UTC time, `20270630T215959Z`. */
function endOfDayInUtc(day: DateString, timeZone: string): string {
    const endOfDay = `${day}T23:59:59`;
    const sameTimeInUtc = new Date(`${endOfDay}Z`);
    const offset = formatDateInTimeZone(sameTimeInUtc, timeZone).slice(endOfDay.length);

    return `${new Date(`${endOfDay}${offset}`).toISOString().slice(0, endOfDay.length).replaceAll(/[-:]/gu, '')}Z`;
}

/** The rule as Google takes it (RFC 5545). `timeZone` is `null` for an all-day event. */
export function toRecurrenceRule({
    every, interval, weekdays, until,
}: EventRepeat, timeZone: string | null): string {
    const parts = [
        `FREQ=${FREQUENCIES[every]}`,
        `INTERVAL=${interval}`,
    ];

    if (weekdays.length > 0) {
        parts.push(`BYDAY=${weekdays.map((weekday) => weekday.slice(0, 2).toUpperCase()).join(',')}`);
    }

    if (until !== null) {
        // The standard requires a day for an all-day event and a UTC time for a timed one.
        parts.push(`UNTIL=${timeZone === null ? until.replaceAll('-', '') : endOfDayInUtc(until, timeZone)}`);
    }

    return `RRULE:${parts.join(';')}`;
}
