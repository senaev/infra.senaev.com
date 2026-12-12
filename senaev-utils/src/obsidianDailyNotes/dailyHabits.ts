import { isNumber } from '../types/Number/Number';
import { isBoolean } from '../types/Boolean';
import { isString } from '../utils/String/isString';
import { isoDayToUtcDate } from '../obsidianReminders/isoDay';

import { isDailyPropertyName } from './dailyMetrics';
import {
    type ReminderNote, expandReminderHeading, noteName,
} from './dailyReminders';
import { ruleOccursOn } from './ruleOccursOn';

export type DailyHabitSection = 'morning' | 'day' | 'evening';

/**
 * A daily habit: a check that each daily note keeps in its frontmatter, defined by a note with
 *
 * ```yaml
 * daily-habit: cold-shower         # the name: the daily note keeps it in `daily-habit__cold-shower`
 * daily-habit-section: morning     # morning, day or evening: where the daily note shows it
 * daily-habit-order: 10            # optional: lower first, then the habits without an order
 * daily-habit-schedule: FREQ=WEEKLY;BYDAY=SU  # optional: the days it is expected; every day without it
 * daily-habit-label: Call Mom      # optional: the text shown; the name of the note without it
 * daily-habit-heading: "{{day}}"   # optional: the link opens this heading of the note
 * daily-habit-retired: true        # optional: no longer added to new daily notes
 * ```
 *
 * In a daily note the property is `true` when the habit was done, `false` when it was skipped, and
 * empty while it is not marked yet. A new daily note gets the property only on the days of the
 * schedule. A daily note shows only the habits that its frontmatter has, so it keeps the habits that
 * were expected that day.
 */
export type DailyHabit = {
    /** The vault path of the note that defines the habit. */
    notePath: string;
    /** The frontmatter property of the daily note that keeps the value, e.g. `daily-habit__cold-shower`. */
    property: string;
    section: DailyHabitSection;
    /** What the daily note shows: `daily-habit-label`, or the name of the defining note. */
    label: string;
    /** A recurrence rule, as `day-reminder-schedule`, or `null` for every day. */
    schedule: string | null;
    /** A heading template with `{{day}}`, as `day-reminder-heading`, or `null` to open the note. */
    heading: string | null;
    retired: boolean;
};

/** `true` done, `false` skipped, `null` expected but not marked yet. */
export type DailyHabitValue = boolean | null;

const HABIT_PROPERTY = 'daily-habit';
const SECTION_PROPERTY = 'daily-habit-section';
const ORDER_PROPERTY = 'daily-habit-order';
const RETIRED_PROPERTY = 'daily-habit-retired';
const SCHEDULE_PROPERTY = 'daily-habit-schedule';
const LABEL_PROPERTY = 'daily-habit-label';
const HEADING_PROPERTY = 'daily-habit-heading';

/** In the order of a day: the order in which a new daily note lists the properties. */
export const DAILY_HABIT_SECTIONS: readonly DailyHabitSection[] = [
    'morning',
    'day',
    'evening',
];

function isSection(value: unknown): value is DailyHabitSection {
    return DAILY_HABIT_SECTIONS.includes(value as DailyHabitSection);
}

function isMissing(value: unknown): boolean {
    return value === undefined || value === null;
}

function isValidSchedule(value: unknown): value is string {
    if (!isString(value)) {
        return false;
    }

    try {
        ruleOccursOn(value, {
            year: 2000,
            month: 1,
            date: 1,
        });

        return true;
    } catch {
        return false;
    }
}

function isValidLabel(value: unknown): value is string {
    return isString(value) && value.trim() !== '' && !/[\r\n]/u.test(value);
}

function isValidHeading(value: unknown): value is string {
    return isString(value) && expandReminderHeading(value, '2000-01-01') !== undefined;
}

/** Whether a new daily note of `day` (`YYYY-MM-DD`) expects `habit`, by its schedule. */
export function dailyHabitOccursOn(habit: DailyHabit, day: string): boolean {
    if (habit.schedule === null) {
        return true;
    }

    const date = isoDayToUtcDate(day);

    return ruleOccursOn(habit.schedule, {
        year: date.getUTCFullYear(),
        month: date.getUTCMonth() + 1,
        date: date.getUTCDate(),
    });
}

/** The link path that the daily note of `day` opens for `habit`: the note, or its heading of that day. */
export function dailyHabitLinkPath(habit: DailyHabit, day: string): string {
    const target = habit.notePath.replace(/\.md$/iu, '');
    const heading = habit.heading === null ? undefined : expandReminderHeading(habit.heading, day);

    return heading === undefined ? target : `${target}#${heading}`;
}

/** Two missing orders are both Infinity, and Infinity - Infinity is NaN, so equal orders compare first. */
function compareOrder(left: { order: number }, right: { order: number }): number {
    return left.order === right.order ? 0 : left.order - right.order;
}

/**
 * The frontmatter property of the daily note for the habit `name`: `call-mom` gives
 * `daily-habit__call-mom`, so habit values stand apart from every other property.
 */
export function dailyHabitProperty(name: string): string {
    return `${HABIT_PROPERTY}__${name}`;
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

        const name = frontmatter[HABIT_PROPERTY];

        if (!isDailyPropertyName(name)) {
            onInvalidHabit(path, HABIT_PROPERTY);
            continue;
        }

        const property = dailyHabitProperty(name);

        if (properties.has(property)) {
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

        const schedule = frontmatter[SCHEDULE_PROPERTY];

        if (!isMissing(schedule) && !isValidSchedule(schedule)) {
            onInvalidHabit(path, SCHEDULE_PROPERTY);
            continue;
        }

        const label = frontmatter[LABEL_PROPERTY];

        if (!isMissing(label) && !isValidLabel(label)) {
            onInvalidHabit(path, LABEL_PROPERTY);
            continue;
        }

        const heading = frontmatter[HEADING_PROPERTY];

        if (!isMissing(heading) && !isValidHeading(heading)) {
            onInvalidHabit(path, HEADING_PROPERTY);
            continue;
        }

        properties.add(property);
        habits.push({
            habit: {
                notePath: path,
                property,
                section,
                label: isValidLabel(label) ? label.trim() : noteName(path),
                schedule: isValidSchedule(schedule) ? schedule : null,
                heading: isValidHeading(heading) ? heading : null,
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
