import { isString } from '../utils/String/isString';
import { isInteger } from '../types/Number/Integer';
import { isNumber } from '../types/Number/Number';
import { isBoolean } from '../types/Boolean';

import type { ReminderNote } from './dailyReminders';

/**
 * A diary score: a number that each daily note gets in its frontmatter, defined by a note with
 *
 * ```yaml
 * diary_score: how_i_feel   # the name: the daily note keeps it in `diary_score-how_i_feel`
 * diary_score-min: 0
 * diary_score-max: 10
 * diary_score-order: 10     # optional: lower first, then the metrics without an order
 * diary_score-higher_is_better: false   # optional, true by default
 * ```
 *
 * Property names join the words of a part with `_` and the parts with `-`, as the MCP tool names do.
 * The defining note is the label of the metric and describes its scale.
 */
export type DiaryScore = {
    /** The vault path of the note that defines the metric. */
    notePath: string;
    /** The frontmatter property of the daily note that keeps the value, e.g. `diary_score-how_i_feel`. */
    property: string;
    min: number;
    max: number;
    higherIsBetter: boolean;
};

const METRIC_PROPERTY = 'diary_score';
const MIN_PROPERTY = 'diary_score-min';
const MAX_PROPERTY = 'diary_score-max';
const ORDER_PROPERTY = 'diary_score-order';
const HIGHER_IS_BETTER_PROPERTY = 'diary_score-higher_is_better';

/** The settings of a score, which no score name may repeat: `diary_score-order` must stay a setting. */
const SETTINGS: readonly string[] = [
    MIN_PROPERTY,
    MAX_PROPERTY,
    ORDER_PROPERTY,
    HIGHER_IS_BETTER_PROPERTY,
];

/** More values than this do not fit on one line of buttons. */
const MAX_VALUES = 21;

/**
 * A name of a check or a score: words joined with `_`, no `-`, so the `-` after the prefix is the only
 * one in the property. A YAML key that needs no quoting, so it reads the same in YAML and in the
 * Properties view.
 */
const DIARY_NAME = /^[\p{L}\p{N}][\p{L}\p{N}_]*$/u;

/**
 * Whether `value` can be the name of a check or a score whose daily note property is
 * `<prefix>-<value>`: see `DIARY_NAME`, and not one of the `settings` (`<prefix>-<setting>`).
 */
export function isDiaryName(value: unknown, prefix: string, settings: readonly string[]): value is string {
    return isString(value) && DIARY_NAME.test(value) && !settings.includes(`${prefix}-${value}`);
}

/** The frontmatter property of the daily note for the score `name`: `how_i_feel` gives `diary_score-how_i_feel`. */
export function diaryScoreProperty(name: string): string {
    return `${METRIC_PROPERTY}-${name}`;
}

export function hasDiaryScore(frontmatter: ReminderNote['frontmatter']): boolean {
    return frontmatter[METRIC_PROPERTY] !== undefined;
}

/** Two missing orders are both Infinity, and Infinity - Infinity is NaN, so equal orders compare first. */
function compareOrder(left: { order: number }, right: { order: number }): number {
    return left.order === right.order ? 0 : left.order - right.order;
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

        if (!isDiaryName(name, METRIC_PROPERTY, SETTINGS)) {
            onInvalidMetric(path, METRIC_PROPERTY);
            continue;
        }

        const property = diaryScoreProperty(name);

        if (properties.has(property)) {
            onInvalidMetric(path, METRIC_PROPERTY);
            continue;
        }

        const min = frontmatter[MIN_PROPERTY];
        const max = frontmatter[MAX_PROPERTY];

        if (!isInteger(min)) {
            onInvalidMetric(path, MIN_PROPERTY);
            continue;
        }

        if (!isInteger(max) || max <= min || max - min >= MAX_VALUES) {
            onInvalidMetric(path, MAX_PROPERTY);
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

        properties.add(property);
        metrics.push({
            metric: {
                notePath: path,
                property,
                min,
                max,
                higherIsBetter: higherIsBetter !== false,
            },
            order: isNumber(order) ? order : Infinity,
        });
    }

    // A stable sort keeps the path order among metrics with the same order.
    return metrics
        .sort(compareOrder)
        .map(({ metric }) => metric);
}

/** The value of `metric` in a daily note's frontmatter, or `undefined` when it is missing or out of range. */
export function readDiaryScoreValue(metric: Pick<DiaryScore, 'property' | 'min' | 'max'>, frontmatter: Readonly<Record<string, unknown>> | undefined): number | undefined {
    const raw = frontmatter?.[metric.property];
    const value = isString(raw) && raw.trim() !== '' ? Number(raw) : raw;

    return isInteger(value) && value >= metric.min && value <= metric.max ? value : undefined;
}

/**
 * The metrics that a daily note with `frontmatter` has: those whose property it has, set or empty, in
 * their order. A note without the property, such as a note older than the metric, shows no selector.
 */
export function diaryScoresOfNote(
    metrics: readonly DiaryScore[],
    frontmatter: Readonly<Record<string, unknown>> | undefined
): DiaryScore[] {
    // Object.hasOwn needs ES2022, newer than the plugin's target.
    return frontmatter === undefined
        ? []
        : metrics.filter((metric) => Object.prototype.hasOwnProperty.call(frontmatter, metric.property));
}

/** A table row whose first cell is a whole number, e.g. `| 7 | Good. Generally felt well. |`. */
const DESCRIPTION_ROW = /^\s*\|\s*(-?\d+)\s*\|([^|]*)\|/u;

/**
 * The description of each value from the table in the text of the note that defines a score: a row
 * whose first cell is the value and whose second cell is its description. Other rows and lines are
 * ignored; the first row of a value wins, and an empty description is skipped.
 */
export function readDiaryScoreDescriptions(noteText: string): Map<number, string> {
    const descriptions = new Map<number, string>();

    for (const line of noteText.split('\n')) {
        const match = DESCRIPTION_ROW.exec(line);
        const value = Number(match?.[1]);
        const description = match?.[2]?.trim() ?? '';

        if (description !== '' && !descriptions.has(value)) {
            descriptions.set(value, description);
        }
    }

    return descriptions;
}

/** How good `value` is on the scale of `metric`: 0 for the worst value, 1 for the best. */
export function diaryScoreValueQuality(metric: DiaryScore, value: number): number {
    const position = (value - metric.min) / (metric.max - metric.min);

    return metric.higherIsBetter ? position : 1 - position;
}
