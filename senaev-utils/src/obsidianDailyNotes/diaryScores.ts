import { isString } from '../utils/String/isString';
import { isInteger } from '../types/Number/Integer';
import { isNumber } from '../types/Number/Number';
import { isBoolean } from '../types/Boolean';
import { hasOwnProperty } from '../utils/Object/hasOwnProperty/hasOwnProperty';
import type { JsonObject } from '../types/Object/JsonObject';
import { isNonEmptyArray } from '../utils/Array/isNonEmptyArray/isNonEmptyArray';

import type { ReminderNote } from './dailyReminders';
import {
    DIARY_TRACKING_DEFAULT_PERSON, DIARY_TRACKING_ORDER_PROPERTY as ORDER_PROPERTY,
    DIARY_TRACKING_PEOPLE_PROPERTY as PEOPLE_PROPERTY, diaryTrackingValueProperty,
} from './diaryTrackingSettings';

/**
 * A diary score: a number that each daily note gets in its frontmatter, defined by a note with
 *
 * ```yaml
 * diary_score: how_i_feel   # the name: the daily note keeps it in `diary_score-senaev-how_i_feel`
 * diary_tracking-order: 10  # optional: lower first, then the metrics without an order
 * diary_tracking-people: [senaev]  # optional: the people who have it, the default person without it
 * diary_score-higher_is_better: false   # optional, true by default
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
    /** The frontmatter property of the daily note that keeps the value, e.g. `diary_score-senaev-how_i_feel`. */
    property: string;
    higherIsBetter: boolean;
};

export const DIARY_SCORE_MIN = 0;
export const DIARY_SCORE_MAX = 10;

const METRIC_PROPERTY = 'diary_score';
const HIGHER_IS_BETTER_PROPERTY = 'diary_score-higher_is_better';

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

/**
 * The people of the item that a note defines: its `diary_tracking-people`, or the default person
 * without it. `undefined` when the setting is not a list of distinct names.
 */
export function readDiaryTrackingPeople(frontmatter: ReminderNote['frontmatter']): string[] | undefined {
    const people = frontmatter[PEOPLE_PROPERTY];

    if (isMissing(people)) {
        return [DIARY_TRACKING_DEFAULT_PERSON];
    }

    if (!isNonEmptyArray(people) || !people.every(isDiaryName)) {
        return undefined;
    }

    if (new Set(people).size !== people.length) {
        return undefined;
    }

    return people;
}

/** The frontmatter property of the daily note for the score `name` of `person`: `diary_score-senaev-how_i_feel`. */
export function diaryScoreProperty(person: string, name: string): string {
    return diaryTrackingValueProperty({
        kind: METRIC_PROPERTY,
        person,
        name,
    });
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
 * definition, and a note whose property an earlier note already uses, is skipped and reported with
 * the property at fault.
 */
export function readDiaryScores(
    notes: readonly ReminderNote[],
    onInvalidMetric: (path: string, property: string) => void
): DiaryScore[] {
    const metrics: { metric: DiaryScore; order: number }[] = [];
    const properties = new Set<string>();
    const sorted = [...notes].sort((left, right) => left.path.localeCompare(right.path));

    for (const { path, frontmatter } of sorted) {
        if (!hasDiaryScore(frontmatter)) {
            continue;
        }

        const name = frontmatter[METRIC_PROPERTY];

        if (!isDiaryName(name)) {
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
                property: diaryScoreProperty(person, name),
            };
        });

        if (personProperties.some(({ property }) => properties.has(property))) {
            onInvalidMetric(path, METRIC_PROPERTY);
            continue;
        }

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

        for (const { person, property } of personProperties) {
            properties.add(property);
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
