import { isString } from '../utils/String/isString';
import { isInteger } from '../types/Number/Integer';

import type { ReminderNote } from './dailyReminders';

/**
 * A daily metric: a number that each daily note gets in its frontmatter, defined by a note with
 *
 * ```yaml
 * evening-metric: how-i-feel   # the property of the daily note
 * evening-metric-min: 0
 * evening-metric-max: 10
 * ```
 *
 * The defining note is the label of the metric and describes its scale.
 */
export type DailyMetric = {
    /** The vault path of the note that defines the metric. */
    notePath: string;
    /** The frontmatter property of the daily note that keeps the value. */
    property: string;
    min: number;
    max: number;
};

const METRIC_PROPERTY = 'evening-metric';
const MIN_PROPERTY = 'evening-metric-min';
const MAX_PROPERTY = 'evening-metric-max';

/** More values than this do not fit on one line of buttons. */
const MAX_VALUES = 21;

/** A YAML key that needs no quoting, so the property reads the same in YAML and in the Properties view. */
const PROPERTY_NAME = /^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u;

export function hasDailyMetric(frontmatter: ReminderNote['frontmatter']): boolean {
    return frontmatter[METRIC_PROPERTY] !== undefined;
}

/**
 * The metrics defined by `notes`, sorted by note path. A note with an invalid definition, and a note
 * whose property another note already uses, is skipped and reported with the property at fault.
 */
export function readDailyMetrics(
    notes: readonly ReminderNote[],
    onInvalidMetric: (path: string, property: string) => void
): DailyMetric[] {
    const metrics: DailyMetric[] = [];
    const properties = new Set<string>();
    const sorted = [...notes].sort((left, right) => left.path.localeCompare(right.path));

    for (const { path, frontmatter } of sorted) {
        if (!hasDailyMetric(frontmatter)) {
            continue;
        }

        const property = frontmatter[METRIC_PROPERTY];

        if (!isString(property) || !PROPERTY_NAME.test(property) || properties.has(property)) {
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

        properties.add(property);
        metrics.push({
            notePath: path,
            property,
            min,
            max,
        });
    }

    return metrics;
}

/** The value of `metric` in a daily note's frontmatter, or `undefined` when it is missing or out of range. */
export function readDailyMetricValue(metric: DailyMetric, frontmatter: Readonly<Record<string, unknown>> | undefined): number | undefined {
    const raw = frontmatter?.[metric.property];
    const value = isString(raw) && raw.trim() !== '' ? Number(raw) : raw;

    return isInteger(value) && value >= metric.min && value <= metric.max ? value : undefined;
}
