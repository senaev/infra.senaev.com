import { isBoolean } from '../types/Boolean';
import { isInteger } from '../types/Number/Integer';
import { type DateString, shiftDateString } from '../types/Time/DateString/DateString';
import type { JsonObject } from '../types/Object/JsonObject';

import { noteName } from './dailyReminders';
import { formatRecordTimestamp } from './diaryRecord';
import {
    type DiaryCheck, type DiaryCheckSection, readDiaryCheckValue,
} from './diaryChecks';
import {
    DIARY_SCORE_MAX, DIARY_SCORE_MIN, type DiaryScore, readDiaryScoreValue,
} from './diaryScores';

/**
 * A diary tracking item: something each daily note keeps in a frontmatter property, today a diary
 * check (`true`, `false`) or a diary score (a whole number). The property is empty while it is not
 * filled, and a daily note has only the items that were expected that day.
 */
export type DiaryTrackingItem = {
    /** The frontmatter property of the daily note, e.g. `diary_tracking-senaev-cold_shower`. */
    id: string;
    /** The name shown in the daily note: the label of a check, the note name of a score. */
    name: string;
    /** The vault path of the note that defines the item and describes when it counts as done. */
    notePath: string;
    /** The person whose value it is: the value property names them. */
    person: string;
    /** Where the daily note shows it. A score has no section of its own: the evening footer shows it. */
    section: DiaryCheckSection;
} & (
    | { kind: 'check' }
    | { kind: 'score'; higherIsBetter: boolean }
);

export type DiaryTrackingValue = boolean | number | null;

/** The part of the owner's day, which decides the items of today to ask about. */
export type DiaryPartOfDay = DiaryCheckSection;

/** How many days before today the open items are looked for. */
export const DIARY_TRACKING_LOOKBACK_DAYS = 7;

export const DIARY_DAY_STARTS_AT_HOUR = 12;
export const DIARY_EVENING_STARTS_AT_HOUR = 20;

const SECTIONS_TO_ASK: Readonly<Record<DiaryPartOfDay, readonly DiaryCheckSection[]>> = {
    morning: ['morning'],
    day: [
        'morning',
        'day',
    ],
    evening: [
        'morning',
        'day',
        'evening',
    ],
};

/** All tracking items, checks first, each kind in its own order. */
export function diaryTrackingItems(checks: readonly DiaryCheck[], scores: readonly DiaryScore[]): DiaryTrackingItem[] {
    return [
        ...checks.map((check): DiaryTrackingItem => {
            return {
                id: check.property,
                name: check.label,
                notePath: check.notePath,
                person: check.person,
                section: check.section,
                kind: 'check',
            };
        }),
        ...scores.map((score): DiaryTrackingItem => {
            return {
                id: score.property,
                name: noteName(score.notePath),
                notePath: score.notePath,
                person: score.person,
                section: 'evening',
                kind: 'score',
                higherIsBetter: score.higherIsBetter,
            };
        }),
    ];
}

/** Morning before 12:00, day until 20:00, evening after. */
export function diaryPartOfDay(hour: number): DiaryPartOfDay {
    if (hour < DIARY_DAY_STARTS_AT_HOUR) {
        return 'morning';
    }

    if (hour < DIARY_EVENING_STARTS_AT_HOUR) {
        return 'day';
    }

    return 'evening';
}

/** Whether an open item of today is asked about at `partOfDay`: morning items from the morning on, and so on. */
export function isAskedToday(item: DiaryTrackingItem, partOfDay: DiaryPartOfDay): boolean {
    return SECTIONS_TO_ASK[partOfDay].includes(item.section);
}

/** The day, the hour (0–23) and the local time `YYYY-MM-DDTHH:mm` of `now` in `timeZone`. */
export function localTime(timeZone: string, now: Date): { date: DateString; hour: number; time: string } {
    // `YYYY-MM-DD HH:mm`, the same local time as the diary record timestamps.
    const timestamp = formatRecordTimestamp(now, timeZone);
    const [
        day = '',
        clock = '',
    ] = timestamp.split(' ');

    const hour = clock.slice(0, 2);

    return {
        date: day,
        hour: Number(hour),
        time: `${day}T${clock}`,
    };
}

/** `count` days before `day`, oldest first, without `day` itself. */
export function previousDays(day: DateString, count: number): DateString[] {
    return Array.from({ length: count }, (_, index) => shiftDateString(day, index - count));
}

/**
 * The value of `item` in a daily note's frontmatter: `undefined` when the note does not have the
 * property (the item was not expected that day), `null` while it is empty or not a valid value.
 */
export function readDiaryTrackingValue(
    item: DiaryTrackingItem,
    frontmatter: Readonly<JsonObject> | undefined
): DiaryTrackingValue | undefined {
    // The same readers as the daily note widgets. The check reader also tells a missing property.
    const check = readDiaryCheckValue({ property: item.id }, frontmatter);

    if (check === undefined || item.kind === 'check') {
        return check;
    }

    return readDiaryScoreValue({ property: item.id }, frontmatter) ?? null;
}

/** The items that a daily note with `frontmatter` has and that are still empty. */
export function unsetDiaryTrackingItems(
    items: readonly DiaryTrackingItem[],
    frontmatter: Readonly<JsonObject> | undefined
): DiaryTrackingItem[] {
    return items.filter((item) => readDiaryTrackingValue(item, frontmatter) === null);
}

/** Why `value` cannot be the value of `item`, or `null` when it can. `null` (empty) always can. */
export function invalidDiaryTrackingValue(item: DiaryTrackingItem, value: unknown): string | null {
    if (value === null) {
        return null;
    }

    if (item.kind === 'check') {
        if (isBoolean(value)) {
            return null;
        }

        return 'a check takes true, false or null';
    }

    if (!isInteger(value) || value < DIARY_SCORE_MIN || value > DIARY_SCORE_MAX) {
        return `a score takes a whole number from ${DIARY_SCORE_MIN} to ${DIARY_SCORE_MAX}, or null`;
    }

    return null;
}
