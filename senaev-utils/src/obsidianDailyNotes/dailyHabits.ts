import { isNumber } from '../types/Number/Number';
import { isBoolean } from '../types/Boolean';

import { isDailyPropertyName } from './dailyMetrics';
import type { ReminderNote } from './dailyReminders';

export type DailyHabitSection = 'morning' | 'evening';

/**
 * A daily habit: a check that each daily note keeps in its frontmatter, defined by a note with
 *
 * ```yaml
 * daily-habit: cold-shower         # the property of the daily note
 * daily-habit-section: morning     # morning or evening: where the daily note shows it
 * daily-habit-order: 10            # optional: lower first, then the habits without an order
 * daily-habit-retired: true        # optional: no longer added to new daily notes
 * ```
 *
 * The defining note is the label of the habit. In a daily note the property is `true` when the
 * habit was done, `false` when it was skipped, and empty while it is not marked yet. A daily note
 * shows only the habits that its frontmatter has, so it keeps the habits that were expected that day.
 */
export type DailyHabit = {
    /** The vault path of the note that defines the habit. */
    notePath: string;
    /** The frontmatter property of the daily note that keeps the value. */
    property: string;
    section: DailyHabitSection;
    retired: boolean;
};

/** `true` done, `false` skipped, `null` expected but not marked yet. */
export type DailyHabitValue = boolean | null;

const HABIT_PROPERTY = 'daily-habit';
const SECTION_PROPERTY = 'daily-habit-section';
const ORDER_PROPERTY = 'daily-habit-order';
const RETIRED_PROPERTY = 'daily-habit-retired';

const SECTIONS: readonly string[] = [
    'morning',
    'evening',
] satisfies DailyHabitSection[];

function isSection(value: unknown): value is DailyHabitSection {
    return SECTIONS.includes(value as string);
}

function isMissing(value: unknown): boolean {
    return value === undefined || value === null;
}

/** Two missing orders are both Infinity, and Infinity - Infinity is NaN, so equal orders compare first. */
function compareOrder(left: { order: number }, right: { order: number }): number {
    return left.order === right.order ? 0 : left.order - right.order;
}

export function hasDailyHabit(frontmatter: ReminderNote['frontmatter']): boolean {
    return frontmatter[HABIT_PROPERTY] !== undefined;
}

/**
 * The habits defined by `notes`, sorted by order, then by note path. A note with an invalid
 * definition, and a note whose property an earlier note already uses, is skipped and reported with
 * the property at fault.
 */
export function readDailyHabits(
    notes: readonly ReminderNote[],
    onInvalidHabit: (path: string, property: string) => void
): DailyHabit[] {
    const habits: { habit: DailyHabit; order: number }[] = [];
    const properties = new Set<string>();
    const sorted = [...notes].sort((left, right) => left.path.localeCompare(right.path));

    for (const { path, frontmatter } of sorted) {
        if (!hasDailyHabit(frontmatter)) {
            continue;
        }

        const property = frontmatter[HABIT_PROPERTY];

        if (!isDailyPropertyName(property) || properties.has(property)) {
            onInvalidHabit(path, HABIT_PROPERTY);
            continue;
        }

        const section = frontmatter[SECTION_PROPERTY];

        if (!isSection(section)) {
            onInvalidHabit(path, SECTION_PROPERTY);
            continue;
        }

        const order = frontmatter[ORDER_PROPERTY];

        if (!isMissing(order) && !(isNumber(order) && Number.isFinite(order))) {
            onInvalidHabit(path, ORDER_PROPERTY);
            continue;
        }

        const retired = frontmatter[RETIRED_PROPERTY];

        if (!isMissing(retired) && !isBoolean(retired)) {
            onInvalidHabit(path, RETIRED_PROPERTY);
            continue;
        }

        properties.add(property);
        habits.push({
            habit: {
                notePath: path,
                property,
                section,
                retired: retired === true,
            },
            order: isNumber(order) ? order : Infinity,
        });
    }

    // A stable sort keeps the path order among habits with the same order.
    return habits
        .sort(compareOrder)
        .map(({ habit }) => habit);
}

/**
 * The value of `habit` in a daily note's frontmatter, or `undefined` when the note does not have the
 * property, so the habit was not expected that day. Any value other than a boolean counts as not marked.
 */
export function readDailyHabitValue(
    habit: DailyHabit,
    frontmatter: Readonly<Record<string, unknown>> | undefined
): DailyHabitValue | undefined {
    // Object.hasOwn needs ES2022, newer than the plugin's target.
    if (frontmatter === undefined || !Object.prototype.hasOwnProperty.call(frontmatter, habit.property)) {
        return undefined;
    }

    const value = frontmatter[habit.property];

    return isBoolean(value) ? value : null;
}

/** The habits of `section` that a daily note with `frontmatter` has, in their order. */
export function dailyHabitsOfNote(
    habits: readonly DailyHabit[],
    section: DailyHabitSection,
    frontmatter: Readonly<Record<string, unknown>> | undefined
): DailyHabit[] {
    return habits.filter((habit) => habit.section === section && readDailyHabitValue(habit, frontmatter) !== undefined);
}
