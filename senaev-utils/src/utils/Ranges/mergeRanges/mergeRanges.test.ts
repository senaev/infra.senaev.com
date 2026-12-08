import {
    describe,
    expect,
    it,
} from 'vitest';

import { RangeTuple } from '../../../types/RangeTuple';

import { mergeRanges } from './mergeRanges';

describe('mergeRanges', () => {
    it('should return empty array for empty input', () => {
        const mergeRangesResult = mergeRanges([]);

        expect(mergeRangesResult).toEqual([]);
    });

    it('should return single range unchanged', () => {
        const mergeRangesResult = mergeRanges([
            [
                1,
                3,
            ],
        ]);

        expect(mergeRangesResult).toEqual([
            [
                1,
                3,
            ],
        ]);
    });

    it('should merge overlapping ranges', () => {
        const mergeRangesResult = mergeRanges([
            [
                1,
                3,
            ],
            [
                2,
                4,
            ],
        ]);

        expect(mergeRangesResult).toEqual([
            [
                1,
                4,
            ],
        ]);

        const mergeRangesResult2 = mergeRanges([
            [
                1,
                4,
            ],
            [
                2,
                3,
            ],
        ]);

        expect(mergeRangesResult2).toEqual([
            [
                1,
                4,
            ],
        ]);
    });

    it('should merge multiple overlapping ranges', () => {
        const mergeRangesResult = mergeRanges([
            [
                1,
                3,
            ],
            [
                2,
                6,
            ],
            [
                5,
                8,
            ],
        ]);

        expect(mergeRangesResult).toEqual([
            [
                1,
                8,
            ],
        ]);
    });

    it('should keep non-overlapping ranges separate', () => {
        const mergeRangesResult = mergeRanges([
            [
                1,
                2,
            ],
            [
                4,
                5,
            ],
            [
                7,
                8,
            ],
        ]);

        expect(mergeRangesResult).toEqual([
            [
                1,
                2,
            ],
            [
                4,
                5,
            ],
            [
                7,
                8,
            ],
        ]);
    });

    it('should handle mix of overlapping and non-overlapping ranges', () => {
        const mergeRangesResult = mergeRanges([
            [
                1,
                3,
            ],
            [
                2,
                4,
            ],
            [
                6,
                8,
            ],
            [
                9,
                10,
            ],
        ]);

        expect(mergeRangesResult).toEqual([
            [
                1,
                4,
            ],
            [
                6,
                8,
            ],
            [
                9,
                10,
            ],
        ]);
    });

    it('should handle ranges with same start point', () => {
        const mergeRangesResult = mergeRanges([
            [
                1,
                4,
            ],
            [
                1,
                3,
            ],
        ]);

        expect(mergeRangesResult).toEqual([
            [
                1,
                4,
            ],
        ]);
    });

    it('should handle ranges with same end point', () => {
        const mergeRangesResult = mergeRanges([
            [
                1,
                4,
            ],
            [
                2,
                4,
            ],
        ]);

        expect(mergeRangesResult).toEqual([
            [
                1,
                4,
            ],
        ]);
    });

    it('should handle completely contained ranges', () => {
        const mergeRangesResult = mergeRanges([
            [
                1,
                6,
            ],
            [
                2,
                4,
            ],
        ]);

        expect(mergeRangesResult).toEqual([
            [
                1,
                6,
            ],
        ]);
    });

    it('should handle unsorted input ranges', () => {
        const mergeRangesResult = mergeRanges([
            [
                2,
                4,
            ],
            [
                1,
                3,
            ],
        ]);

        expect(mergeRangesResult).toEqual([
            [
                1,
                4,
            ],
        ]);
    });

    it('does not sort original array', () => {
        const original: RangeTuple<number>[] = [
            [
                5,
                6,
            ],
            [
                1,
                3,
            ],
        ];

        mergeRanges(original);

        expect(original).toEqual([
            [
                5,
                6,
            ],
            [
                1,
                3,
            ],
        ]);
    });

    it('should not mutate input ranges', () => {
        const input: RangeTuple<number>[] = [
            [
                1,
                3,
            ],
            [
                2,
                4,
            ],
        ];
        const serialized = JSON.stringify(input);
        const originalInput = JSON.parse(serialized);

        mergeRanges(input);
        expect(input).toEqual(originalInput);
    });
});
