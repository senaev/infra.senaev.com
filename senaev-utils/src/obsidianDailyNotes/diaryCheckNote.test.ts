import {
    describe, expect, it,
} from 'vitest';

import { parseDiaryCheckExplanation } from './diaryCheckNote';
import { DiaryTrackingNoteError } from './diaryTrackingNote';

const VALID_NOTE = [
    '---',
    'diary_tracking-check: cold_shower',
    '---',
    '# 🚿 Cold shower',
    '',
    '[[habits]]',
    '',
    '## Key question',
    '',
    'Did I take a **cold** shower?',
    '',
    '## Criteria',
    '',
    '- Done: at least a shower that is not hot.',
    '- Skipping is fine after a bad night.',
    '',
    '### Why',
    '',
    'More energy.',
    '',
    '## [[2024-08-17]]',
    '',
    'Skipped.',
].join('\n');

function errorOf(content: string): DiaryTrackingNoteError {
    try {
        parseDiaryCheckExplanation(content);
    } catch (error) {
        if (error instanceof DiaryTrackingNoteError) {
            return error;
        }

        throw error;
    }

    throw new Error('The note was accepted');
}

describe('parseDiaryCheckExplanation', () => {
    it('reads the title, the key question and the criteria with their Markdown, ignoring other sections', () => {
        const explanation = parseDiaryCheckExplanation(VALID_NOTE);

        expect(explanation).toEqual({
            name: '🚿 Cold shower',
            keyQuestion: 'Did I take a **cold** shower?',
            criteria: [
                '- Done: at least a shower that is not hot.',
                '- Skipping is fine after a bad night.',
                '',
                '### Why',
                '',
                'More energy.',
            ].join('\n'),
        });
    });

    it('rejects a note without a title', () => {
        const withoutTitle = VALID_NOTE.replace('# 🚿 Cold shower', 'Cold shower');

        const titleError = errorOf(withoutTitle);

        expect(titleError.message).toBe('The note must start with a level-one title');
    });

    it('rejects a missing key question', () => {
        const withoutQuestion = VALID_NOTE.replace('## Key question', '## Question');

        const questionError = errorOf(withoutQuestion);

        expect(questionError.message).toBe('The Key question section is missing');
    });

    it('rejects a key question of two paragraphs, with its line', () => {
        const twoParagraphs = VALID_NOTE.replace('shower?', 'shower?\n\nOr a cool one?');
        const error = errorOf(twoParagraphs);

        expect(error.message).toBe('Key question must contain one paragraph');
        expect(error.line).toBe(8);
    });

    it('rejects empty criteria and repeated criteria', () => {
        const empty = [
            '# Plan the next day',
            '## Key question',
            'Did I plan tomorrow?',
            '## Criteria',
            '## [[2024-10-03]]',
            'Forgot.',
        ].join('\n');

        const emptyError = errorOf(empty);
        const repeated = errorOf(`${VALID_NOTE}\n\n## Criteria\n\nAgain.`);

        expect(emptyError.message).toBe('Criteria must not be empty');
        expect(repeated.message).toBe('The Criteria section appears more than once');
    });
});
