import {
    describe, expect, it,
} from 'vitest';

import {
    diaryScoresOfNote, diaryScoreValueQuality, readDiaryScoreDescriptions, readDiaryScores, readDiaryScoreValue,
} from './diaryScores';

describe('readDiaryScoreDescriptions', () => {
    it('reads the description of each value from the table rows', () => {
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

        expect([...readDiaryScoreDescriptions(text)]).toEqual([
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
                'Both calm \\| alert.',
            ],
        ]);
    });
});

const scale = { diary_score: 'mood' };

describe('readDiaryScores', () => {
    it('reads metrics sorted by note path and skips notes without one', () => {
        const invalid: string[][] = [];
        const metrics = readDiaryScores([
            {
                path: 'habits/Sleep.md',
                // A range left from before is ignored: every score is 0–10.
                frontmatter: {
                    diary_score: 'sleep',
                    'diary_score-min': 1,
                    'diary_score-max': 5,
                },
            },
            {
                path: 'habits/Mood.md',
                frontmatter: scale,
            },
            {
                path: 'Other.md',
                frontmatter: { 'evening-reminder': 'Journal' },
            },
        ], (path, property) => invalid.push([
            path,
            property,
        ]));

        expect(metrics).toEqual([
            {
                notePath: 'habits/Mood.md',
                property: 'diary_score-mood',
                higherIsBetter: true,
            },
            {
                notePath: 'habits/Sleep.md',
                property: 'diary_score-sleep',
                higherIsBetter: true,
            },
        ]);
        expect(invalid).toEqual([]);
    });

    it('sorts by order, then by path, and reads the direction of the scale', () => {
        const notes = [
            {
                path: 'A.md',
                frontmatter: {
                    ...scale,
                    diary_score: 'a',
                },
            },
            {
                path: 'B.md',
                frontmatter: {
                    ...scale,
                    diary_score: 'b',
                    'diary_score-order': 20,
                    'diary_score-higher_is_better': false,
                },
            },
            {
                path: 'C.md',
                frontmatter: {
                    ...scale,
                    diary_score: 'c',
                    'diary_score-order': 10,
                    'diary_score-higher_is_better': true,
                },
            },
            {
                path: 'D.md',
                frontmatter: {
                    ...scale,
                    diary_score: 'd',
                    'diary_score-order': null,
                },
            },
        ];
        const metrics = readDiaryScores(notes, () => {
            throw new Error('Unexpected invalid metric');
        });
        const summary = metrics.map(({ property, higherIsBetter }) => `${property}:${String(higherIsBetter)}`);

        expect(summary).toEqual([
            'diary_score-c:true',
            'diary_score-b:false',
            'diary_score-a:true',
            'diary_score-d:true',
        ]);
    });

    it('reports invalid definitions and a property used twice', () => {
        const invalid: string[][] = [];
        const notes = [
            { diary_score: 'has space' },
            { diary_score: 42 },
            { diary_score: '' },
            {
                ...scale,
                'diary_score-order': 'first',
            },
            {
                ...scale,
                'diary_score-higher_is_better': 'no',
            },
            scale,
            scale,
        ].map((frontmatter, index) => {
            return {
                path: `Note ${String(index).padStart(2, '0')}.md`,
                frontmatter,
            };
        });
        const metrics = readDiaryScores(notes, (path, property) => invalid.push([
            path,
            property,
        ]));

        const notePaths = metrics.map(({ notePath }) => notePath);

        expect(notePaths).toEqual(['Note 05.md']);
        expect(invalid).toEqual([
            [
                'Note 00.md',
                'diary_score',
            ],
            [
                'Note 01.md',
                'diary_score',
            ],
            [
                'Note 02.md',
                'diary_score',
            ],
            [
                'Note 03.md',
                'diary_score-order',
            ],
            [
                'Note 04.md',
                'diary_score-higher_is_better',
            ],
            [
                'Note 06.md',
                'diary_score',
            ],
        ]);
    });
});

describe('diaryScoresOfNote', () => {
    const feel = {
        notePath: 'Feel.md',
        property: 'diary_score-how_i_feel',
        higherIsBetter: true,
    };
    const stress = {
        ...feel,
        notePath: 'Stress.md',
        property: 'diary_score-stress',
    };

    it('keeps the metrics whose property the note has, set or empty, in their order', () => {
        const both = diaryScoresOfNote([
            feel,
            stress,
        ], {
            'diary_score-stress': 3,
            'diary_score-how_i_feel': null,
        });
        const one = diaryScoresOfNote([
            feel,
            stress,
        ], { 'diary_score-stress': 3 });

        expect(both).toEqual([
            feel,
            stress,
        ]);
        expect(one).toEqual([stress]);
    });

    it('shows no metric in a note without their properties, such as an old note', () => {
        const old = diaryScoresOfNote([
            feel,
            stress,
        ], { 'diary_check-call_mom': true });
        const withoutFrontmatter = diaryScoresOfNote([
            feel,
            stress,
        ], undefined);

        expect(old).toEqual([]);
        expect(withoutFrontmatter).toEqual([]);
    });
});

describe('readDiaryScoreValue', () => {
    const metric = {
        notePath: 'Mood.md',
        property: 'mood',
        higherIsBetter: true,
    };

    it('reads whole numbers from 0 to 10, also written as text', () => {
        const lowest = readDiaryScoreValue(metric, { mood: 0 });
        const highest = readDiaryScoreValue(metric, { mood: 10 });
        const text = readDiaryScoreValue(metric, { mood: '3' });

        expect(lowest).toBe(0);
        expect(highest).toBe(10);
        expect(text).toBe(3);
    });

    it('ignores missing, out of range and non-number values', () => {
        for (const mood of [
            undefined,
            null,
            '',
            -1,
            11,
            2.5,
            'three',
            true,
        ]) {
            const value = readDiaryScoreValue(metric, { mood });
            const label = String(mood);

            expect(value, label).toBeUndefined();
        }

        const withoutFrontmatter = readDiaryScoreValue(metric, undefined);

        expect(withoutFrontmatter).toBeUndefined();
    });
});

describe('diaryScoreValueQuality', () => {
    const better = {
        notePath: 'Mood.md',
        property: 'mood',
        higherIsBetter: true,
    };
    const worse = {
        ...better,
        higherIsBetter: false,
    };

    it('goes from 0 for the worst value to 1 for the best', () => {
        const qualities = [
            0,
            5,
            10,
        ].map((value) => [
            diaryScoreValueQuality(better, value),
            diaryScoreValueQuality(worse, value),
        ]);

        expect(qualities).toEqual([
            [
                0,
                1,
            ],
            [
                0.5,
                0.5,
            ],
            [
                1,
                0,
            ],
        ]);
    });
});
