import { isPositiveInteger } from '../types/Number/PositiveInteger';

/**
 * The evening Telegram message that asks for today's diary scores. cluster-helper sends and edits
 * it; obsidian-sync keeps its id in the daily note and reports the changes of that note.
 */

/** The frontmatter property of the daily note with the id of its open Telegram message. */
export const DIARY_SCORES_MESSAGE_PROPERTY = 'telegram_diary_scores_message';

/** A score that the daily note has: `value` is `null` while it is empty. */
export type DiaryScoreState = {
    /** The frontmatter property, e.g. `diary_score-mood`. */
    id: string;
    /** The note name of the score, e.g. `Mood`. */
    name: string;
    value: number | null;
};

/** The scores of a day and its open message, the answer of obsidian-sync's `GET /diary-scores`. */
export type DiaryScoresState = {
    /** `YYYY-MM-DD` */
    date: string;
    /** The id of the open Telegram message, or `null` when there is none. */
    messageId: number | null;
    /** The scores that the daily note has, empty when there is no daily note. */
    scores: DiaryScoreState[];
};

/** The message id kept in a daily note's frontmatter, or `null` when there is none or it is not an id. */
export function readDiaryScoresMessageId(frontmatter: Readonly<Record<string, unknown>> | undefined): number | null {
    const value = frontmatter?.[DIARY_SCORES_MESSAGE_PROPERTY];

    return isPositiveInteger(value) ? value : null;
}
