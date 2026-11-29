import {
    describe, expect, it,
} from 'vitest';

import { checkRangesAdjacent } from './checkRangesAdjacent';

describe('checkRangesAdjacent', () => {
    it('should return true for adjacent ranges', () => {
        const checkRangesAdjacentResult = checkRangesAdjacent([
            1,
            5,
        ], [
            5,
            10,
        ]);

        expect(checkRangesAdjacentResult).toBe(true);

        const checkRangesAdjacentResult2 = checkRangesAdjacent([
            5,
            10,
        ], [
            1,
            5,
        ]);

        expect(checkRangesAdjacentResult2).toBe(true);

        const checkRangesAdjacentResult3 = checkRangesAdjacent(
            [
                -5,
                0,
            ],
            [
                0,
                5,
            ]
        );

        expect(checkRangesAdjacentResult3).toBe(true);

        const checkRangesAdjacentResult4 = checkRangesAdjacent(
            [
                0,
                5,
            ],
            [
                -5,
                0,
            ]
        );

        expect(checkRangesAdjacentResult4).toBe(true);
    });

    it('should return false for non-adjacent ranges', () => {
        const checkRangesAdjacentResult = checkRangesAdjacent([
            1,
            5,
        ], [
            6,
            10,
        ]);

        expect(checkRangesAdjacentResult).toBe(false);

        const checkRangesAdjacentResult3 = checkRangesAdjacent([
            1,
            5,
        ], [
            4,
            10,
        ]);

        expect(checkRangesAdjacentResult3).toBe(false);

        const checkRangesAdjacentResult2 = checkRangesAdjacent([
            1,
            5,
        ], [
            0,
            3,
        ]);

        expect(checkRangesAdjacentResult2).toBe(false);
    });

    it('should handle ranges with reversed order', () => {
        const checkRangesAdjacentResult = checkRangesAdjacent([
            5,
            1,
        ], [
            5,
            10,
        ]);

        expect(checkRangesAdjacentResult).toBe(true);

        const checkRangesAdjacentResult2 = checkRangesAdjacent([
            10,
            5,
        ], [
            5,
            1,
        ]);

        expect(checkRangesAdjacentResult2).toBe(true);
    });

    it('should return false for overlapping ranges', () => {
        const checkRangesAdjacentResult = checkRangesAdjacent([
            1,
            5,
        ], [
            3,
            7,
        ]);

        expect(checkRangesAdjacentResult).toBe(false);

        const checkRangesAdjacentResult2 = checkRangesAdjacent([
            1,
            5,
        ], [
            1,
            5,
        ]);

        expect(checkRangesAdjacentResult2).toBe(false);

        const checkRangesAdjacentResult3 = checkRangesAdjacent([
            1,
            5,
        ], [
            3,
            5,
        ]);

        expect(checkRangesAdjacentResult3).toBe(false);

        const checkRangesAdjacentResult4 = checkRangesAdjacent([
            1,
            10,
        ], [
            5,
            7,
        ]);

        expect(checkRangesAdjacentResult4).toBe(false);
    });
});
