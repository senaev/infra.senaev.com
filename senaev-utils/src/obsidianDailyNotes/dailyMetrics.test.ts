import {
    describe, expect, it,
} from 'vitest';

import { readDailyMetrics, readDailyMetricValue } from './dailyMetrics';

const scale = {
    'evening-metric': 'mood',
    'evening-metric-min': 0,
    'evening-metric-max': 10,
};

describe('readDailyMetrics', () => {
    it('reads metrics sorted by note path and skips notes without one', () => {
        const invalid: string[][] = [];
        const metrics = readDailyMetrics([
            {
                path: 'habits/Sleep.md',
                frontmatter: {
                    'evening-metric': 'sleep',
                    'evening-metric-min': 1,
                    'evening-metric-max': 5,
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
            },
            {
                notePath: 'habits/Sleep.md',
                property: 'sleep',
                min: 1,
                max: 5,
            },
        ]);
        expect(invalid).toEqual([]);
    });

    it('reports invalid definitions and a property used twice', () => {
        const invalid: string[][] = [];
        const notes = [
            { 'evening-metric': 'has space' },
            { 'evening-metric': 42 },
            { 'evening-metric': '' },
            {
                ...scale,
                'evening-metric-min': '0',
            },
            {
                ...scale,
                'evening-metric-max': 0,
            },
            {
                ...scale,
                'evening-metric-max': 2.5,
            },
            {
                ...scale,
                'evening-metric-max': 100,
            },
            scale,
            scale,
        ].map((frontmatter, index) => {
            return {
                path: `Note ${index}.md`,
                frontmatter,
            };
        });
        const metrics = readDailyMetrics(notes, (path, property) => invalid.push([
            path,
            property,
        ]));

        const notePaths = metrics.map(({ notePath }) => notePath);

        expect(notePaths).toEqual(['Note 7.md']);
        expect(invalid).toEqual([
            [
                'Note 0.md',
                'evening-metric',
            ],
            [
                'Note 1.md',
                'evening-metric',
            ],
            [
                'Note 2.md',
                'evening-metric',
            ],
            [
                'Note 3.md',
                'evening-metric-min',
            ],
            [
                'Note 4.md',
                'evening-metric-max',
            ],
            [
                'Note 5.md',
                'evening-metric-max',
            ],
            [
                'Note 6.md',
                'evening-metric-max',
            ],
            [
                'Note 8.md',
                'evening-metric',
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
