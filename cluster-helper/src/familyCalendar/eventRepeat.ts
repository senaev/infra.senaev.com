import { invalidArguments } from 'senaev-utils/src/commands/CommandError';
import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import { type DateString, dateStringToUtcDate } from 'senaev-utils/src/types/Time/DateString/DateString';
import { formatDateInTimeZone } from 'senaev-utils/src/utils/Date/formatDateInTimeZone/formatDateInTimeZone';
import { getObjectKeys } from 'senaev-utils/src/utils/Object/getObjectKeys/getObjectKeys';

import type { FamilyCalendarEventTime } from './listFamilyCalendarEvents';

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
    const toMoment = (offsetMoment: Date): Date => {
        const offset = formatDateInTimeZone(offsetMoment, timeZone).slice(endOfDay.length);

        return new Date(`${endOfDay}${offset}`);
    };
    // The first result can have the offset of the next day, when the clocks change then. It is at most
    // some hours off, so the second one has the offset of the end of this day.
    const almostEnd = toMoment(new Date(`${endOfDay}Z`));
    const end = toMoment(almostEnd);

    return `${end.toISOString().slice(0, endOfDay.length).replaceAll(/[-:]/gu, '')}Z`;
}

/** The rule as Google takes it (RFC 5545). `time` is the time of the first occurrence. */
export function toRecurrenceRule({
    every, interval, weekdays, until,
}: EventRepeat, time: FamilyCalendarEventTime): string {
    const firstDay = time.type === 'allDay' ? time.firstDay : time.start.slice(0, 'YYYY-MM-DD'.length);
    const firstWeekday = WEEKDAYS[dateStringToUtcDate(firstDay).getUTCDay()];

    if (weekdays.length > 0 && !weekdays.some((weekday) => weekday === firstWeekday)) {
        throw invalidArguments(`The first occurrence is on ${firstWeekday}, which is not in "weekdays"`);
    }

    if (until !== null && until < firstDay) {
        throw invalidArguments('"until" must not be before the first occurrence');
    }

    const parts = [
        `FREQ=${FREQUENCIES[every]}`,
        `INTERVAL=${interval}`,
    ];

    if (weekdays.length > 0) {
        parts.push(`BYDAY=${weekdays.map((weekday) => weekday.slice(0, 2).toUpperCase()).join(',')}`);
    }

    if (until !== null) {
        // The standard requires a day for an all-day event and a UTC time for a timed one.
        parts.push(`UNTIL=${time.type === 'allDay' ? until.replaceAll('-', '') : endOfDayInUtc(until, time.timeZone)}`);
    }

    return `RRULE:${parts.join(';')}`;
}
