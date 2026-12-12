import {
    describe, expect, it,
} from 'vitest';

import {
    diaryScoreValueQuality, readDiaryScores, readDiaryScoreValue,
} from './diaryScores';

const scale = {
    'diary-score': 'mood',
    'diary-score-min': 0,
    'diary-score-max': 10,
};

describe('readDiaryScores', () => {
    it('reads metrics sorted by note path and skips notes without one', () => {
        const invalid: string[][] = [];
        const metrics = readDiaryScores([
            {
                path: 'habits/Sleep.md',
                frontmatter: {
                    'diary-score': 'sleep',
                    'diary-score-min': 1,
                    'diary-score-max': 5,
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
                property: 'diary-score__mood',
                min: 0,
                max: 10,
                higherIsBetter: true,
            },
            {
                notePath: 'habits/Sleep.md',
                property: 'diary-score__sleep',
                min: 1,
                max: 5,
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
                    'diary-score': 'a',
                },
            },
            {
                path: 'B.md',
                frontmatter: {
                    ...scale,
                    'diary-score': 'b',
                    'diary-score-order': 20,
                    'diary-score-higher-is-better': false,
                },
            },
            {
                path: 'C.md',
                frontmatter: {
                    ...scale,
                    'diary-score': 'c',
                    'diary-score-order': 10,
                    'diary-score-higher-is-better': true,
                },
            },
            {
                path: 'D.md',
                frontmatter: {
                    ...scale,
                    'diary-score': 'd',
                    'diary-score-order': null,
                },
            },
        ];
        const metrics = readDiaryScores(notes, () => {
            throw new Error('Unexpected invalid metric');
        });
        const summary = metrics.map(({ property, higherIsBetter }) => `${property}:${String(higherIsBetter)}`);

        expect(summary).toEqual([
            'diary-score__c:true',
            'diary-score__b:false',
            'diary-score__a:true',
            'diary-score__d:true',
        ]);
    });

    it('reports invalid definitions and a property used twice', () => {
        const invalid: string[][] = [];
        const notes = [
            { 'diary-score': 'has space' },
            { 'diary-score': 42 },
            { 'diary-score': '' },
            {
                ...scale,
                'diary-score-min': '0',
            },
            {
                ...scale,
                'diary-score-max': 0,
            },
            {
                ...scale,
                'diary-score-max': 2.5,
            },
            {
                ...scale,
                'diary-score-max': 100,
            },
            {
                ...scale,
                'diary-score-order': 'first',
            },
            {
                ...scale,
                'diary-score-higher-is-better': 'no',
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

        expect(notePaths).toEqual(['Note 09.md']);
        expect(invalid).toEqual([
            [
                'Note 00.md',
                'diary-score',
            ],
            [
                'Note 01.md',
                'diary-score',
            ],
            [
                'Note 02.md',
                'diary-score',
            ],
            [
                'Note 03.md',
                'diary-score-min',
            ],
            [
                'Note 04.md',
                'diary-score-max',
            ],
            [
                'Note 05.md',
                'diary-score-max',
            ],
            [
                'Note 06.md',
                'diary-score-max',
            ],
            [
                'Note 07.md',
                'diary-score-order',
            ],
            [
                'Note 08.md',
                'diary-score-higher-is-better',
            ],
            [
                'Note 10.md',
                'diary-score',
            ],
        ]);
    });
});

describe('readDiaryScoreValue', () => {
    const metric = {
        notePath: 'Mood.md',
        property: 'mood',
        min: 1,
        max: 5,
        higherIsBetter: true,
    };

    it('reads whole numbers in the range, also written as text', () => {
        const lowest = readDiaryScoreValue(metric, { mood: 1 });
        const highest = readDiaryScoreValue(metric, { mood: 5 });
        const text = readDiaryScoreValue(metric, { mood: '3' });

        expect(lowest).toBe(1);
        expect(highest).toBe(5);
        expect(text).toBe(3);
    });

    it('ignores missing, out of range and non-number values', () => {
        for (const mood of [
            undefined,
            null,
            '',
            0,
            6,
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
        min: 0,
        max: 10,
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
