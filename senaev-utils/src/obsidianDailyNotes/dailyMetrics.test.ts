import {
    describe, expect, it,
} from 'vitest';

import {
    dailyMetricValueQuality, readDailyMetrics, readDailyMetricValue,
} from './dailyMetrics';

const scale = {
    'daily-metric': 'mood',
    'daily-metric-min': 0,
    'daily-metric-max': 10,
};

describe('readDailyMetrics', () => {
    it('reads metrics sorted by note path and skips notes without one', () => {
        const invalid: string[][] = [];
        const metrics = readDailyMetrics([
            {
                path: 'habits/Sleep.md',
                frontmatter: {
                    'daily-metric': 'sleep',
                    'daily-metric-min': 1,
                    'daily-metric-max': 5,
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
                property: 'mood',
                min: 0,
                max: 10,
                higherIsBetter: true,
            },
            {
                notePath: 'habits/Sleep.md',
                property: 'sleep',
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
                    'daily-metric': 'a',
                },
            },
            {
                path: 'B.md',
                frontmatter: {
                    ...scale,
                    'daily-metric': 'b',
                    'daily-metric-order': 20,
                    'daily-metric-higher-is-better': false,
                },
            },
            {
                path: 'C.md',
                frontmatter: {
                    ...scale,
                    'daily-metric': 'c',
                    'daily-metric-order': 10,
                    'daily-metric-higher-is-better': true,
                },
            },
            {
                path: 'D.md',
                frontmatter: {
                    ...scale,
                    'daily-metric': 'd',
                    'daily-metric-order': null,
                },
            },
        ];
        const metrics = readDailyMetrics(notes, () => {
            throw new Error('Unexpected invalid metric');
        });
        const summary = metrics.map(({ property, higherIsBetter }) => `${property}:${String(higherIsBetter)}`);

        expect(summary).toEqual([
            'c:true',
            'b:false',
            'a:true',
            'd:true',
        ]);
    });

    it('reports invalid definitions and a property used twice', () => {
        const invalid: string[][] = [];
        const notes = [
            { 'daily-metric': 'has space' },
            { 'daily-metric': 42 },
            { 'daily-metric': '' },
            {
                ...scale,
                'daily-metric-min': '0',
            },
            {
                ...scale,
                'daily-metric-max': 0,
            },
            {
                ...scale,
                'daily-metric-max': 2.5,
            },
            {
                ...scale,
                'daily-metric-max': 100,
            },
            {
                ...scale,
                'daily-metric-order': 'first',
            },
            {
                ...scale,
                'daily-metric-higher-is-better': 'no',
            },
            scale,
            scale,
        ].map((frontmatter, index) => {
            return {
                path: `Note ${String(index).padStart(2, '0')}.md`,
                frontmatter,
            };
        });
        const metrics = readDailyMetrics(notes, (path, property) => invalid.push([
            path,
            property,
        ]));

        const notePaths = metrics.map(({ notePath }) => notePath);

        expect(notePaths).toEqual(['Note 09.md']);
        expect(invalid).toEqual([
            [
                'Note 00.md',
                'daily-metric',
            ],
            [
                'Note 01.md',
                'daily-metric',
            ],
            [
                'Note 02.md',
                'daily-metric',
            ],
            [
                'Note 03.md',
                'daily-metric-min',
            ],
            [
                'Note 04.md',
                'daily-metric-max',
            ],
            [
                'Note 05.md',
                'daily-metric-max',
            ],
            [
                'Note 06.md',
                'daily-metric-max',
            ],
            [
                'Note 07.md',
                'daily-metric-order',
            ],
            [
                'Note 08.md',
                'daily-metric-higher-is-better',
            ],
            [
                'Note 10.md',
                'daily-metric',
            ],
        ]);
    });
});

describe('readDailyMetricValue', () => {
    const metric = {
        notePath: 'Mood.md',
        property: 'mood',
        min: 1,
        max: 5,
        higherIsBetter: true,
    };

    it('reads whole numbers in the range, also written as text', () => {
        const lowest = readDailyMetricValue(metric, { mood: 1 });
        const highest = readDailyMetricValue(metric, { mood: 5 });
        const text = readDailyMetricValue(metric, { mood: '3' });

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
            const value = readDailyMetricValue(metric, { mood });
            const label = String(mood);

            expect(value, label).toBeUndefined();
        }

        const withoutFrontmatter = readDailyMetricValue(metric, undefined);

        expect(withoutFrontmatter).toBeUndefined();
    });
});

describe('dailyMetricValueQuality', () => {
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
            dailyMetricValueQuality(better, value),
            dailyMetricValueQuality(worse, value),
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
