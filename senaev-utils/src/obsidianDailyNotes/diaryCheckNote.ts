import {
    DiaryTrackingNoteError, originalMarkdown, readOneParagraphSection, readRequiredSection, readTrackingNote,
    readTrackingNoteTitle,
} from './diaryTrackingNote';

/**
 * What a check note says about its check, with its Markdown kept. A check note has its own note, like a
 * score note:
 *
 * ```markdown
 * # 🚿 Cold shower
 *
 * ## Key question
 *
 * Did I take a cold shower?
 *
 * ## Criteria
 *
 * - Done: at least a shower that is not hot, in the morning.
 * - Skipping is fine after a bad night.
 * ```
 *
 * Other sections, such as dated logs, may follow.
 */
export type DiaryCheckExplanation = {
    name: string;
    /** A yes or no question, e.g. `Did I take a cold shower?`. */
    keyQuestion: string;
    /** When the check counts as done, and when skipping it is fine. */
    criteria: string;
};

/** Reads a check note; throws `DiaryTrackingNoteError` with the line to fix when it breaks the format. */
export function parseDiaryCheckExplanation(content: string): DiaryCheckExplanation {
    const trackingNote = readTrackingNote(content);
    const name = readTrackingNoteTitle(trackingNote);
    const keyQuestion = readOneParagraphSection(trackingNote, 'Key question');
    const criteria = readRequiredSection(trackingNote, 'Criteria');
    const text = originalMarkdown(trackingNote.note, criteria.blocks);

    if (text === '') {
        throw new DiaryTrackingNoteError('Criteria must not be empty', criteria.heading);
    }

    return {
        name,
        keyQuestion,
        criteria: text,
    };
}
