import { isBoolean } from '../types/Boolean';
import { isInteger } from '../types/Number/Integer';
import {
    isoDayToUtcDate, utcDateToIsoDay, type IsoDay,
} from '../obsidianReminders/isoDay';

import { noteName } from './dailyReminders';
import { type DiaryCheck, type DiaryCheckSection } from './diaryChecks';
import { type DiaryScore, readDiaryScoreValue } from './diaryScores';

/**
 * A diary tracking item: something each daily note keeps in a frontmatter property, today a diary
 * check (`true`, `false`) or a diary score (a whole number). The property is empty while it is not
 * filled, and a daily note has only the items that were expected that day.
 */
export type DiaryTrackingItem = {
    /** The frontmatter property of the daily note, e.g. `diary_check-cold_shower`. */
    id: string;
    /** The name shown in the daily note: the label of a check, the note name of a score. */
    name: string;
    /** The vault path of the note that defines the item and describes when it counts as done. */
    notePath: string;
    /** Where the daily note shows it. A score has no section of its own: the evening footer shows it. */
    section: DiaryCheckSection;
} & (
    | { kind: 'check' }
    | { kind: 'score'; min: number; max: number; higherIsBetter: boolean }
);

export type DiaryTrackingValue = boolean | number | null;

/** The part of the owner's day, which decides the items of today to ask about. */
export type DiaryPartOfDay = DiaryCheckSection;

/** How many days before today the open items are looked for. */
export const DIARY_TRACKING_LOOKBACK_DAYS = 7;

const DAY_STARTS_AT_HOUR = 12;
const EVENING_STARTS_AT_HOUR = 18;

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
                section: check.section,
                kind: 'check',
            };
        }),
        ...scores.map((score): DiaryTrackingItem => {
            return {
                id: score.property,
                name: noteName(score.notePath),
                notePath: score.notePath,
                section: 'evening',
                kind: 'score',
                min: score.min,
                max: score.max,
                higherIsBetter: score.higherIsBetter,
            };
        }),
    ];
}

/** Morning before 12:00, day until 18:00, evening after. */
export function diaryPartOfDay(hour: number): DiaryPartOfDay {
    if (hour < DAY_STARTS_AT_HOUR) {
        return 'morning';
    }

    if (hour < EVENING_STARTS_AT_HOUR) {
        return 'day';
    }

    return 'evening';
}

/** Whether an open item of today is asked about at `partOfDay`: morning items from the morning on, and so on. */
export function isAskedToday(item: DiaryTrackingItem, partOfDay: DiaryPartOfDay): boolean {
    return SECTIONS_TO_ASK[partOfDay].includes(item.section);
}

/** The hour (0–23) and the local time `YYYY-MM-DDTHH:mm` of `now` in `timeZone`. */
export function localTime(timeZone: string, now: Date): { hour: number; time: string } {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).formatToParts(now);
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? '';
    const hour = part('hour');

    return {
        hour: Number(hour),
        time: `${part('year')}-${part('month')}-${part('day')}T${hour}:${part('minute')}`,
    };
}

/** `count` days before `day`, oldest first, without `day` itself. */
export function previousDays(day: IsoDay, count: number): IsoDay[] {
    const start = isoDayToUtcDate(day);

    return Array.from({ length: count }, (_, index) => {
        const date = new Date(start);

        date.setUTCDate(date.getUTCDate() - (count - index));

        return utcDateToIsoDay(date);
    });
}

/**
 * The value of `item` in a daily note's frontmatter: `undefined` when the note does not have the
 * property (the item was not expected that day), `null` while it is empty or not a valid value.
 */
export function readDiaryTrackingValue(
    item: DiaryTrackingItem,
    frontmatter: Readonly<Record<string, unknown>> | undefined
): DiaryTrackingValue | undefined {
    // Object.hasOwn needs ES2022, newer than the plugin's target.
    if (frontmatter === undefined || !Object.prototype.hasOwnProperty.call(frontmatter, item.id)) {
        return undefined;
    }

    if (item.kind === 'score') {
        // The same reading as the daily note widgets, which also accept a quoted number.
        const score: DiaryScore = {
            notePath: item.notePath,
            property: item.id,
            min: item.min,
            max: item.max,
            higherIsBetter: item.higherIsBetter,
        };

        return readDiaryScoreValue(score, frontmatter) ?? null;
    }

    const value = frontmatter[item.id];

    // As `readDiaryCheckValue`: any value other than a boolean counts as not marked.
    return isBoolean(value) ? value : null;
}

/** The items that a daily note with `frontmatter` has and that are still empty. */
export function unsetDiaryTrackingItems(
    items: readonly DiaryTrackingItem[],
    frontmatter: Readonly<Record<string, unknown>> | undefined
): DiaryTrackingItem[] {
    return items.filter((item) => readDiaryTrackingValue(item, frontmatter) === null);
}

/** Why `value` cannot be the value of `item`, or `null` when it can. `null` (empty) always can. */
export function invalidDiaryTrackingValue(item: DiaryTrackingItem, value: unknown): string | null {
    if (value === null) {
        return null;
    }

    if (item.kind === 'check') {
        return isBoolean(value) ? null : 'a check takes true, false or null';
    }

    if (!isInteger(value) || value < item.min || value > item.max) {
        return `a score takes a whole number from ${item.min} to ${item.max}, or null`;
    }

    return null;
}
