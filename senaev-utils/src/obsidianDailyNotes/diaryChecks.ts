import { isNumber } from '../types/Number/Number';
import { isBoolean } from '../types/Boolean';
import { isString } from '../utils/String/isString';
import { dateStringToUtcDate } from '../types/Time/DateString/DateString';
import { hasOwnProperty } from '../utils/Object/hasOwnProperty/hasOwnProperty';
import type { JsonObject } from '../types/Object/JsonObject';

import { isDiaryName, readDiaryTrackingPeople } from './diaryScores';
import {
    type ReminderNote, expandReminderHeading, noteName,
} from './dailyReminders';
import { ruleOccursOn } from './ruleOccursOn';
import {
    DIARY_TRACKING_HEADING_PROPERTY as HEADING_PROPERTY,
    DIARY_TRACKING_LABEL_PROPERTY as LABEL_PROPERTY,
    DIARY_TRACKING_ORDER_PROPERTY as ORDER_PROPERTY,
    DIARY_TRACKING_SCHEDULE_PROPERTY as SCHEDULE_PROPERTY,
    DIARY_TRACKING_SECTION_PROPERTY as SECTION_PROPERTY,
    DIARY_TRACKING_PEOPLE_PROPERTY as PEOPLE_PROPERTY,
    diaryTrackingValueProperty,
} from './diaryTrackingSettings';

export type DiaryCheckSection = 'morning' | 'day' | 'evening';

/**
 * A diary check: a check that each daily note keeps in its frontmatter, defined by a note with
 *
 * ```yaml
 * diary_check: cold_shower         # the name: the daily note keeps it in `diary_check-senaev-cold_shower`
 * diary_tracking-section: morning  # morning, day or evening: where the daily note shows it
 * diary_tracking-order: 10         # optional: lower first, then the habits without an order
 * diary_tracking-schedule: FREQ=WEEKLY;BYDAY=SU  # optional: the days it is expected; every day without it
 * diary_tracking-label: Call Mom   # optional: the text shown; the name of the note without it
 * diary_tracking-heading: "{{day}}"  # optional: the link opens this heading of the note
 * diary_tracking-people: [senaev]  # optional: the people who have it, the default person without it
 * ```
 *
 * To stop a habit, end its schedule with `UNTIL` (`FREQ=DAILY;UNTIL=20270101`): new daily notes no
 * longer get it, and the daily notes that have it still show it.
 *
 * The name follows the rules of `isDiaryName`: words joined with `_`.
 * In a daily note the property is `true` when the habit was done, `false` when it was cancelled, and
 * empty while it is not marked yet. A new daily note gets the property only on the days of the
 * schedule. A daily note shows only the habits that its frontmatter has, so it keeps the habits that
 * were expected that day.
 */
export type DiaryCheck = {
    /** The vault path of the note that defines the habit. */
    notePath: string;
    /** One of the people of the note: a note of two people defines a habit for each. */
    person: string;
    /** The frontmatter property of the daily note that keeps the value, e.g. `diary_check-senaev-cold_shower`. */
    property: string;
    section: DiaryCheckSection;
    /** What the daily note shows: `diary_tracking-label`, or the name of the defining note. */
    label: string;
    /** A recurrence rule (RRULE), or `null` for every day. */
    schedule: string | null;
    /** A heading template with `{{day}}`, or `null` to open the note. */
    heading: string | null;
};

/** `true` done, `false` cancelled, `null` expected but not marked yet. */
export type DiaryCheckValue = boolean | null;

const HABIT_PROPERTY = 'diary_check';

/** In the order of a day: the order in which a new daily note lists the properties. */
export const DIARY_CHECK_SECTIONS: readonly DiaryCheckSection[] = [
    'morning',
    'day',
    'evening',
];

function isSection(value: unknown): value is DiaryCheckSection {
    return DIARY_CHECK_SECTIONS.includes(value as DiaryCheckSection);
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
export function diaryCheckOccursOn(habit: DiaryCheck, day: string): boolean {
    if (habit.schedule === null) {
        return true;
    }

    const date = dateStringToUtcDate(day);

    return ruleOccursOn(habit.schedule, {
        year: date.getUTCFullYear(),
        month: date.getUTCMonth() + 1,
        date: date.getUTCDate(),
    });
}

/** The link path that the daily note of `day` opens for `habit`: the note, or its heading of that day. */
export function diaryCheckLinkPath(habit: DiaryCheck, day: string): string {
    const target = habit.notePath.replace(/\.md$/iu, '');
    const heading = habit.heading === null ? undefined : expandReminderHeading(habit.heading, day);

    if (heading === undefined) {
        return target;
    }

    return `${target}#${heading}`;
}

type OrderedHabit = { habit: DiaryCheck; order: number };

/**
 * By section, in the order of a day, as the daily note shows them, then by order. Two missing orders
 * are both Infinity, and Infinity - Infinity is NaN, so equal orders compare first.
 */
function compareHabits(left: OrderedHabit, right: OrderedHabit): number {
    const bySection = DIARY_CHECK_SECTIONS.indexOf(left.habit.section) - DIARY_CHECK_SECTIONS.indexOf(right.habit.section);

    if (bySection !== 0) {
        return bySection;
    }

    if (left.order === right.order) {
        return 0;
    }

    return left.order - right.order;
}

/** The frontmatter property of the daily note for the check `name` of `person`: `diary_check-senaev-call_mom`. */
export function diaryCheckProperty(person: string, name: string): string {
    return diaryTrackingValueProperty({
        kind: HABIT_PROPERTY,
        person,
        name,
    });
}

export function hasDiaryCheck(frontmatter: ReminderNote['frontmatter']): boolean {
    return frontmatter[HABIT_PROPERTY] !== undefined;
}

/**
 * The habits defined by `notes`, sorted by section (morning, day, evening), then by order, then by
 * note path. A note with an invalid
 * definition, and a note whose property an earlier note already uses, is skipped and reported with
 * the property at fault.
 */
export function readDiaryChecks(
    notes: readonly ReminderNote[],
    onInvalidHabit: (path: string, property: string) => void
): DiaryCheck[] {
    const habits: OrderedHabit[] = [];
    const properties = new Set<string>();
    const sorted = [...notes].sort((left, right) => left.path.localeCompare(right.path));

    for (const { path, frontmatter } of sorted) {
        if (!hasDiaryCheck(frontmatter)) {
            continue;
        }

        const name = frontmatter[HABIT_PROPERTY];

        if (!isDiaryName(name)) {
            onInvalidHabit(path, HABIT_PROPERTY);
            continue;
        }

        const people = readDiaryTrackingPeople(frontmatter);

        if (people === undefined) {
            onInvalidHabit(path, PEOPLE_PROPERTY);
            continue;
        }

        const personProperties = people.map((person) => {
            return {
                person,
                property: diaryCheckProperty(person, name),
            };
        });

        if (personProperties.some(({ property }) => properties.has(property))) {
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

        for (const { person, property } of personProperties) {
            properties.add(property);
            habits.push({
                habit: {
                    notePath: path,
                    person,
                    property,
                    section,
                    label: isValidLabel(label) ? label.trim() : noteName(path),
                    schedule: isValidSchedule(schedule) ? schedule : null,
                    heading: isValidHeading(heading) ? heading : null,
                },
                order: isNumber(order) ? order : Infinity,
            });
        }
    }

    // A stable sort keeps the path order among habits with the same section and order.
    return habits
        .sort(compareHabits)
        .map(({ habit }) => habit);
}

/**
 * The value of `habit` in a daily note's frontmatter, or `undefined` when the note does not have the
 * property, so the habit was not expected that day. Any value other than a boolean counts as not marked.
 */
export function readDiaryCheckValue(
    habit: Pick<DiaryCheck, 'property'>,
    frontmatter: Readonly<JsonObject> | undefined
): DiaryCheckValue | undefined {
    // Object.hasOwn needs ES2022, newer than the plugin's target.
    if (frontmatter === undefined || !hasOwnProperty(frontmatter, habit.property)) {
        return undefined;
    }

    const value = frontmatter[habit.property];

    if (isBoolean(value)) {
        return value;
    }

    return null;
}

/** The habits of `section` that a daily note with `frontmatter` has, in their order. */
export function diaryChecksOfNote(
    habits: readonly DiaryCheck[],
    section: DiaryCheckSection,
    frontmatter: Readonly<JsonObject> | undefined
): DiaryCheck[] {
    return habits.filter((habit) => habit.section === section && readDiaryCheckValue(habit, frontmatter) !== undefined);
}
