import { RRule } from 'rrule';

import {
    type DateString, dateStringToUtcDate, utcDateToDateString,
} from '../types/Time/DateString/DateString';

// Recurrence as the Obsidian Tasks plugin reads it: the text after 🔁, parsed by
// `rrule`, with an optional ` when done` that counts the next date from the completion
// day instead of from the date.

const RECURRENCE = /^([a-zA-Z0-9, !]+?)( when done)?$/iu;

type ParsedRecurrence = {
    options: NonNullable<ReturnType<typeof RRule.parseText>>;
    isWhenDone: boolean;
};

function parseRecurrence(text: string): ParsedRecurrence | null {
    const match = RECURRENCE.exec(text);

    if (match === null) {
        return null;
    }

    try {
        const trimmedText = (match[1] ?? '').trim();
        const options = RRule.parseText(trimmedText);

        if (options === null || options.freq === undefined) {
            return null;
        }

        return {
            options,
            isWhenDone: match[2] !== undefined,
        };
    } catch {
        return null;
    }
}

/** An error message, or `null` when the Tasks plugin can read the recurrence. */
export function validateRecurrence(text: string): string | null {
    if (parseRecurrence(text) === null) {
        return `invalid recurrence "${text}"; use the Tasks plugin wording, e.g. "every week", "every 3 months", "every 90 days when done"`;
    }

    return null;
}

function monthIndex(date: Date): number {
    return date.getUTCFullYear() * 12 + date.getUTCMonth();
}

function lastDayOfMonth(monthIndexValue: number): Date {
    const date = new Date(0);

    const wholeValue = Math.floor(monthIndexValue / 12);

    date.setUTCFullYear(wholeValue, (monthIndexValue % 12) + 1, 0);

    return date;
}

/**
 * Like the Tasks plugin, "every month" from January 31 gives the end of February, not
 * March 31: a monthly or yearly rule without "on" never skips a whole period.
 */
function clampSkippedPeriod(rule: RRule, base: Date, next: Date): Date {
    const text = rule.toText();
    const month = /every( \d+)? months?/u.exec(text);
    const year = /every( \d+)? years?/u.exec(text);

    if (text.includes(' on ') || (month === null && year === null)) {
        return next;
    }

    const periodMonths = month === null
        ? 12 * Number(year?.[1] ?? 1)
        : Number(month[1] ?? 1);
    const targetMonth = monthIndex(base) + periodMonths;

    if (monthIndex(next) > targetMonth) {
        return lastDayOfMonth(targetMonth);
    }

    return next;
}

/**
 * The date of the next occurrence when a recurring reminder is completed: the date
 * plus the interval, or the completion day plus the interval for ` when done`.
 */
export function getNextRecurrenceDueDate({
    recurrence, date, completedOn,
}: { recurrence: string; date: DateString; completedOn: DateString }): DateString {
    const parsed = parseRecurrence(recurrence);

    if (parsed === null) {
        throw new Error(`Invalid recurrence: ${recurrence}`);
    }

    const base = dateStringToUtcDate(parsed.isWhenDone ? completedOn : date);
    const rule = new RRule({
        ...parsed.options,
        dtstart: base,
    });
    const endOfBaseDay = new Date(base.getTime() + (24 * 60 * 60 * 1000) - 1);
    const next = rule.after(endOfBaseDay);

    if (next === null) {
        throw new Error(`The recurrence "${recurrence}" has no next date`);
    }

    const clampSkippedPeriodResult = clampSkippedPeriod(rule, base, next);

    return utcDateToDateString(clampSkippedPeriodResult);
}
