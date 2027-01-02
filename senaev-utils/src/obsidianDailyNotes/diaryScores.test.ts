import {
    describe, expect, it,
} from 'vitest';

import {
    diaryScoresOfNote, diaryScoreValueQuality, readDiaryScores, readDiaryScoreValue,
} from './diaryScores';

const scale = {
    'diary_tracking-score': 'mood',
    'diary_tracking-people': ['senaev'],
};

describe('readDiaryScores', () => {
    it('reads metrics sorted by note path and skips notes without one', () => {
        const invalid: string[][] = [];
        const metrics = readDiaryScores([
            {
                path: 'habits/Sleep.md',
                // A range left from before is ignored: every score is 0–10.
                frontmatter: {
                    'diary_tracking-score': 'sleep',
                    'diary_tracking-people': ['senaev'],
                    'diary_tracking-senaev-min': 1,
                    'diary_tracking-senaev-max': 5,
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
                person: 'senaev',
                property: 'diary_tracking-senaev-mood',
                higherIsBetter: true,
            },
            {
                notePath: 'habits/Sleep.md',
                person: 'senaev',
                property: 'diary_tracking-senaev-sleep',
                higherIsBetter: true,
            },
        ]);
        expect(invalid).toEqual([]);
    });

    it('defines a metric for each person of the note, and reports a people setting that is not a list of distinct names', () => {
        const invalid: string[][] = [];
        const metrics = readDiaryScores([
            {
                path: 'habits/Mood.md',
                frontmatter: {
                    'diary_tracking-score': 'mood',
                    'diary_tracking-people': [
                        'senaev',
                        'wife',
                    ],
                    'diary_tracking-higher_is_better': false,
                },
            },
            ...[
                [],
                'senaev',
                [
                    'senaev',
                    'senaev',
                ],
                ['two words'],
            ].map((people, index) => {
                return {
                    path: `habits/Bad ${index}.md`,
                    frontmatter: {
                        'diary_tracking-score': `bad_${index}`,
                        'diary_tracking-people': people,
                    },
                };
            }),
        ], (path, property) => invalid.push([
            path,
            property,
        ]));

        expect(metrics).toEqual([
            {
                notePath: 'habits/Mood.md',
                person: 'senaev',
                property: 'diary_tracking-senaev-mood',
                higherIsBetter: false,
            },
            {
                notePath: 'habits/Mood.md',
                person: 'wife',
                property: 'diary_tracking-wife-mood',
                higherIsBetter: false,
            },
        ]);
        const expectedInvalid = Array.from({ length: 4 }, (_, index) => [
            `habits/Bad ${index}.md`,
            'diary_tracking-people',
        ]);

        expect(invalid).toEqual(expectedInvalid);
    });

    it('sorts by order, then by path, and reads the direction of the scale', () => {
        const notes = [
            {
                path: 'A.md',
                frontmatter: {
                    ...scale,
                    'diary_tracking-score': 'a',
                },
            },
            {
                path: 'B.md',
                frontmatter: {
                    ...scale,
                    'diary_tracking-score': 'b',
                    'diary_tracking-order': 20,
                    'diary_tracking-higher_is_better': false,
                },
            },
            {
                path: 'C.md',
                frontmatter: {
                    ...scale,
                    'diary_tracking-score': 'c',
                    'diary_tracking-order': 10,
                    'diary_tracking-higher_is_better': true,
                },
            },
            {
                path: 'D.md',
                frontmatter: {
                    ...scale,
                    'diary_tracking-score': 'd',
                    'diary_tracking-order': null,
                },
            },
        ];
        const metrics = readDiaryScores(notes, () => {
            throw new Error('Unexpected invalid metric');
        });
        const summary = metrics.map(({ property, higherIsBetter }) => `${property}:${String(higherIsBetter)}`);

        expect(summary).toEqual([
            'diary_tracking-senaev-c:true',
            'diary_tracking-senaev-b:false',
            'diary_tracking-senaev-a:true',
            'diary_tracking-senaev-d:true',
        ]);
    });

    it('reports invalid definitions and a property used twice', () => {
        const invalid: string[][] = [];
        const notes = [
            { 'diary_tracking-score': 'has space' },
            { 'diary_tracking-score': 42 },
            { 'diary_tracking-score': '' },
            {
                ...scale,
                'diary_tracking-order': 'first',
            },
            {
                ...scale,
                'diary_tracking-higher_is_better': 'no',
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
                'diary_tracking-score',
            ],
            [
                'Note 01.md',
                'diary_tracking-score',
            ],
            [
                'Note 02.md',
                'diary_tracking-score',
            ],
            [
                'Note 03.md',
                'diary_tracking-order',
            ],
            [
                'Note 04.md',
                'diary_tracking-higher_is_better',
            ],
            [
                'Note 06.md',
                'diary_tracking-score',
            ],
        ]);
    });
});

describe('diaryScoresOfNote', () => {
    const feel = {
        notePath: 'Feel.md',
        person: 'senaev',
        property: 'diary_tracking-senaev-how_i_feel',
        higherIsBetter: true,
    };
    const stress = {
        ...feel,
        notePath: 'Stress.md',
        person: 'senaev',
        property: 'diary_tracking-senaev-stress',
    };

    it('keeps the metrics whose property the note has, set or empty, in their order', () => {
        const both = diaryScoresOfNote([
            feel,
            stress,
        ], {
            'diary_tracking-senaev-stress': 3,
            'diary_tracking-senaev-how_i_feel': null,
        });
        const one = diaryScoresOfNote([
            feel,
            stress,
        ], { 'diary_tracking-senaev-stress': 3 });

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
        ], { 'diary_tracking-senaev-call_mom': true });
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
        person: 'senaev',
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
        person: 'senaev',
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
