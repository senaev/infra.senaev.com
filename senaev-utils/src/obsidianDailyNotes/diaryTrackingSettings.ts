export const DIARY_TRACKING_CHECK_PROPERTY = 'diary_tracking-check';
export const DIARY_TRACKING_SCORE_PROPERTY = 'diary_tracking-score';
export const DIARY_TRACKING_HIGHER_IS_BETTER_PROPERTY = 'diary_tracking-higher_is_better';
export const DIARY_TRACKING_SECTION_PROPERTY = 'diary_tracking-section';
export const DIARY_TRACKING_ORDER_PROPERTY = 'diary_tracking-order';
export const DIARY_TRACKING_SCHEDULE_PROPERTY = 'diary_tracking-schedule';
export const DIARY_TRACKING_LABEL_PROPERTY = 'diary_tracking-label';
export const DIARY_TRACKING_HEADING_PROPERTY = 'diary_tracking-heading';
/** The people who have the item, e.g. `[senaev, <wife>]`: a daily note keeps a value for each of them. */
export const DIARY_TRACKING_PEOPLE_PROPERTY = 'diary_tracking-people';

/** The person shown by the owner's Obsidian widgets and diary append tool. */
export const DIARY_TRACKING_OWNER = 'senaev';

/** Daily values share one key format across checks and scores. */
export function diaryTrackingValueProperty(person: string, name: string): string {
    return `diary_tracking-${person}-${name}`;
}
