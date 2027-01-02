import { isString } from '../utils/String/isString';
import { isInteger } from '../types/Number/Integer';
import { isNumber } from '../types/Number/Number';
import { isBoolean } from '../types/Boolean';
import { hasOwnProperty } from '../utils/Object/hasOwnProperty/hasOwnProperty';
import type { JsonObject } from '../types/Object/JsonObject';
import { isNonEmptyArray } from '../utils/Array/isNonEmptyArray/isNonEmptyArray';

import type { ReminderNote } from './dailyReminders';
import {
    DIARY_TRACKING_CHECK_PROPERTY, DIARY_TRACKING_HIGHER_IS_BETTER_PROPERTY as HIGHER_IS_BETTER_PROPERTY,
    DIARY_TRACKING_ORDER_PROPERTY as ORDER_PROPERTY, DIARY_TRACKING_SCORE_PROPERTY as METRIC_PROPERTY,
    DIARY_TRACKING_PEOPLE_PROPERTY as PEOPLE_PROPERTY, diaryTrackingValueProperty,
} from './diaryTrackingSettings';

/**
 * A diary score: a number that each daily note gets in its frontmatter, defined by a note with
 *
 * ```yaml
 * diary_tracking-score: how_i_feel   # the name: the daily note keeps it in `diary_tracking-senaev-how_i_feel`
 * diary_tracking-order: 10  # optional: lower first, then the metrics without an order
 * diary_tracking-people: [senaev]  # required: the people who have this score
 * diary_tracking-higher_is_better: false   # optional, true by default
 * ```
 *
 * Every score is a whole number from `DIARY_SCORE_MIN` to `DIARY_SCORE_MAX`.
 * Property names join the words of a part with `_` and the parts with `-`, as the MCP tool names do.
 * The defining note is the label of the metric and describes its scale.
 */
export type DiaryScore = {
    /** The vault path of the note that defines the metric. */
    notePath: string;
    /** One of the people of the note: a note of two people defines a metric for each. */
    person: string;
    /** The frontmatter property of the daily note that keeps the value, e.g. `diary_tracking-senaev-how_i_feel`. */
    property: string;
    higherIsBetter: boolean;
};

export const DIARY_SCORE_MIN = 0;
export const DIARY_SCORE_MAX = 10;

/**
 * A name of a check, a score or a person: words joined with `_`, no `-`, so the `-` between the parts
 * of a property are the only ones. A YAML key that needs no quoting, so it reads the same in YAML and
 * in the Properties view.
 */
const DIARY_NAME = /^[\p{L}\p{N}][\p{L}\p{N}_]*$/u;

/** Whether `value` can be the name of a check, a score or a person: see `DIARY_NAME`. */
export function isDiaryName(value: unknown): value is string {
    return isString(value) && DIARY_NAME.test(value);
}

/** The item's required list of distinct people. */
export function readDiaryTrackingPeople(frontmatter: ReminderNote['frontmatter']): string[] | undefined {
    const people = frontmatter[PEOPLE_PROPERTY];

    if (!isNonEmptyArray(people) || !people.every(isDiaryName)) {
        return undefined;
    }

    if (new Set(people).size !== people.length) {
        return undefined;
    }

    return people;
}

export function hasDiaryScore(frontmatter: ReminderNote['frontmatter']): boolean {
    return frontmatter[METRIC_PROPERTY] !== undefined;
}

/** Two missing orders are both Infinity, and Infinity - Infinity is NaN, so equal orders compare first. */
function compareOrder(left: { order: number }, right: { order: number }): number {
    if (left.order === right.order) {
        return 0;
    }

    return left.order - right.order;
}

function isMissing(value: unknown): boolean {
    return value === undefined || value === null;
}

/**
 * The metrics defined by `notes`, sorted by order, then by note path. A note with an invalid
 * definition, a repeated score ID, or an ID also used by a check is reported and skipped.
 */
export function readDiaryScores(
    notes: readonly ReminderNote[],
    onInvalidMetric: (path: string, property: string) => void
): DiaryScore[] {
    const metrics: { metric: DiaryScore; order: number }[] = [];
    const names = new Set<string>();
    const checkNames = new Set(notes.map(({ frontmatter }) => frontmatter[DIARY_TRACKING_CHECK_PROPERTY]));
    const sorted = [...notes].sort((left, right) => left.path.localeCompare(right.path));

    for (const { path, frontmatter } of sorted) {
        if (!hasDiaryScore(frontmatter)) {
            continue;
        }

        const name = frontmatter[METRIC_PROPERTY];

        if (!isDiaryName(name) || names.has(name) || checkNames.has(name)) {
            onInvalidMetric(path, METRIC_PROPERTY);
            continue;
        }

        const people = readDiaryTrackingPeople(frontmatter);

        if (people === undefined) {
            onInvalidMetric(path, PEOPLE_PROPERTY);
            continue;
        }

        const personProperties = people.map((person) => {
            return {
                person,
                property: diaryTrackingValueProperty(person, name),
            };
        });

        const order = frontmatter[ORDER_PROPERTY];

        if (!isMissing(order) && !(isNumber(order) && Number.isFinite(order))) {
            onInvalidMetric(path, ORDER_PROPERTY);
            continue;
        }

        const higherIsBetter = frontmatter[HIGHER_IS_BETTER_PROPERTY];

        if (!isMissing(higherIsBetter) && !isBoolean(higherIsBetter)) {
            onInvalidMetric(path, HIGHER_IS_BETTER_PROPERTY);
            continue;
        }

        names.add(name);

        for (const { person, property } of personProperties) {
            metrics.push({
                metric: {
                    notePath: path,
                    person,
                    property,
                    higherIsBetter: higherIsBetter !== false,
                },
                order: isNumber(order) ? order : Infinity,
            });
        }
    }

    // A stable sort keeps the path order among metrics with the same order.
    return metrics
        .sort(compareOrder)
        .map(({ metric }) => metric);
}

/** The value of `metric` in a daily note's frontmatter, or `undefined` when it is missing or out of range. */
export function readDiaryScoreValue(metric: Pick<DiaryScore, 'property'>, frontmatter: Readonly<JsonObject> | undefined): number | undefined {
    const raw = frontmatter?.[metric.property];
    const value = isString(raw) && raw.trim() !== '' ? Number(raw) : raw;

    if (isInteger(value) && value >= DIARY_SCORE_MIN && value <= DIARY_SCORE_MAX) {
        return value;
    }

    return undefined;
}

/**
 * The metrics that a daily note with `frontmatter` has: those whose property it has, set or empty, in
 * their order. A note without the property, such as a note older than the metric, shows no selector.
 */
export function diaryScoresOfNote(
    metrics: readonly DiaryScore[],
    frontmatter: Readonly<JsonObject> | undefined
): DiaryScore[] {
    // Object.hasOwn needs ES2022, newer than the plugin's target.
    if (frontmatter === undefined) {
        return [];
    }

    return metrics.filter((metric) => hasOwnProperty(frontmatter, metric.property));
}

/** How good `value` is on the scale of `metric`: 0 for the worst value, 1 for the best. */
export function diaryScoreValueQuality(metric: DiaryScore, value: number): number {
    const position = (value - DIARY_SCORE_MIN) / (DIARY_SCORE_MAX - DIARY_SCORE_MIN);

    if (metric.higherIsBetter) {
        return position;
    }

    return 1 - position;
}
