import {
    describe, expect, it,
} from 'vitest';

import { parseDiaryScoreExplanation, readDiaryScoreDescriptions } from './diaryScoreNote';

describe('readDiaryScoreDescriptions', () => {
    it('reads plain-text labels from valid rows of a legacy score table', () => {
        const text = [
            '# Mood',
            '',
            '| Score | Description |',
            '| ----- | ----------- |',
            '| 2     | Great. Felt wonderful. |',
            '|1|Okay.|',
            '| 0 |  |',
            '| 1 | A second row of 1. |',
            '4 | Both calm \\| alert.',
            'Not a | 3 | row',
        ].join('\n');

        const descriptions = readDiaryScoreDescriptions(text);

        expect(descriptions).toEqual(new Map([
            [
                2,
                'Great. Felt wonderful.',
            ],
            [
                1,
                'Okay.',
            ],
            [
                4,
                'Both calm | alert.',
            ],
        ]));
    });

    it('labels usable ratings from the Ratings section even when the explanation is invalid', () => {
        const text = [
            '# Mood',
            '',
            '## Description',
            '',
            '| Score | Meaning |',
            '| --- | --- |',
            '| 1 | Unrelated table |',
            '',
            '## **Ratings**',
            '',
            '| Score | Meaning |',
            '| --- | --- |',
            '| 2 | |',
            '| 2 | First usable label |',
            '| 2 | Duplicate usable label |',
            '| **7** | **Calm** \\| [alert](https://example.com) |',
            '| 11 | Out of range |',
        ].join('\n');

        const descriptions = readDiaryScoreDescriptions(text);
        const explanation = parseDiaryScoreExplanation(text);

        expect(descriptions).toEqual(new Map([
            [
                2,
                'First usable label',
            ],
            [
                7,
                'Calm | alert',
            ],
        ]));
        expect(explanation).toHaveProperty('issues');
    });
});
