import type { Integer } from '../types/Number/Integer';
import type { DateString } from '../types/Time/DateString/DateString';
import { isPositiveInteger, type PositiveInteger } from '../types/Number/PositiveInteger';
import type { JsonObject } from '../types/Object/JsonObject';
import { getObjectKeys } from '../utils/Object/getObjectKeys/getObjectKeys';

import type { DiaryCheckExplanation } from './diaryCheckNote';

/**
 * The evening Telegram message that asks for today's diary tracking items. cluster-helper sends and edits
 * it; obsidian-sync keeps its id in the daily note and reports the changes of that note.
 */

const MESSAGE_PROPERTY_PREFIX = 'telegram_diary_tracking_items_message-';

/** The frontmatter property of the daily note with the id of the Telegram message of `person`. */
export function diaryTrackingItemsMessageProperty(person: string): string {
    return `${MESSAGE_PROPERTY_PREFIX}${person}`;
}

/** The people whose message id a daily note's frontmatter keeps. */
export function readDiaryTrackingItemsMessagePeople(frontmatter: Readonly<JsonObject> | undefined): string[] {
    const keys = getObjectKeys(frontmatter ?? {});

    return keys
        .filter((key) => key.startsWith(MESSAGE_PROPERTY_PREFIX))
        .map((key) => key.slice(MESSAGE_PROPERTY_PREFIX.length))
        .filter((person) => readDiaryTrackingItemsMessageId(frontmatter, person) !== null);
}

/** An item that the daily note has: `value` is `null` while it is empty. */
export type DiaryTrackingItemState = {
    /** The frontmatter property, e.g. `diary_check-senaev-cold_shower` or `diary_score-senaev-mood`. */
    id: string;
    /** The label of a check or the note name of a score, e.g. `Mood`. */
    name: string;
} & (
    | { kind: 'check'; value: boolean | null }
    | { kind: 'score'; value: Integer | null }
);

/** A score definition returned by obsidian-sync. The prose preserves the note's Markdown formatting. */
export type DiaryScoreExplanation = {
    name: string;
    description: string;
    keyQuestion: string;
    /** The meaning of each rating from 0 to 10, indexed by score. */
    ratings: string[];
    guidance: string;
};

/** What the note of an item says about it, the answer of obsidian-sync's `GET /diary-tracking-items/explanation`. */
export type DiaryTrackingItemExplanation =
    | { kind: 'check' } & DiaryCheckExplanation
    | { kind: 'score' } & DiaryScoreExplanation;

/** The checks and scores of a day and its message, the answer of obsidian-sync's `GET /diary-tracking-items`. */
export type DiaryTrackingItemsState = {
    date: DateString;
    /** The id of the Telegram message, or `null` when there is none. */
    messageId: PositiveInteger | null;
    /** The checks and then the scores that the daily note has, empty when there is no daily note. */
    items: DiaryTrackingItemState[];
};

/** The id of the message of `person` kept in a daily note's frontmatter, or `null` when there is none or it is not an id. */
export function readDiaryTrackingItemsMessageId(
    frontmatter: Readonly<JsonObject> | undefined,
    person: string
): PositiveInteger | null {
    const value = frontmatter?.[diaryTrackingItemsMessageProperty(person)];

    if (isPositiveInteger(value)) {
        return value;
    }

    return null;
}
