/**
 * The settings that a note of a check or a score can have, the same for both kinds. A setting has two
 * parts and the value of an item in a daily note three (`diary_check-<person>-<name>`), so no value
 * can be taken for a setting.
 */
export const DIARY_TRACKING_SECTION_PROPERTY = 'diary_tracking-section';
export const DIARY_TRACKING_ORDER_PROPERTY = 'diary_tracking-order';
export const DIARY_TRACKING_SCHEDULE_PROPERTY = 'diary_tracking-schedule';
export const DIARY_TRACKING_LABEL_PROPERTY = 'diary_tracking-label';
export const DIARY_TRACKING_HEADING_PROPERTY = 'diary_tracking-heading';

/**
 * The person whose items every item note defines for now. Later each note lists its people, and a
 * daily note keeps the values of all of them.
 *
 * A person is named like their note in the vault. The name follows the rules of `isDiaryName`, so
 * the parts of a value property stay apart.
 */
export const DIARY_TRACKING_DEFAULT_PERSON = 'senaev';

/** The frontmatter property of a daily note with a value: `diary_check`, `senaev` and `cold_shower` give `diary_check-senaev-cold_shower`. */
export function diaryTrackingValueProperty({
    kind, person, name,
}: {
    /** The property that names the item in its note: `diary_check` or `diary_score`. */
    kind: string;
    person: string;
    name: string;
}): string {
    return `${kind}-${person}-${name}`;
}
