import {
    describe, expect, it,
} from 'vitest';

import { checkRangesIntersection } from './checkRangesIntersection';

describe('checkRangesIntersection', () => {
    it('should return true when ranges overlap', () => {
        const checkRangesIntersectionResult = checkRangesIntersection([
            1,
            5,
        ], [
            3,
            7,
        ]);

        expect(checkRangesIntersectionResult).toBe(true);

        const checkRangesIntersectionResult2 = checkRangesIntersection([
            3,
            7,
        ], [
            1,
            5,
        ]);

        expect(checkRangesIntersectionResult2).toBe(true);
    });

    it('should return true when one range is contained within another', () => {
        const checkRangesIntersectionResult = checkRangesIntersection([
            1,
            10,
        ], [
            3,
            7,
        ]);

        expect(checkRangesIntersectionResult).toBe(true);

        const checkRangesIntersectionResult2 = checkRangesIntersection([
            3,
            7,
        ], [
            1,
            10,
        ]);

        expect(checkRangesIntersectionResult2).toBe(true);
    });

    it('should return false when ranges touch at endpoints', () => {
        const checkRangesIntersectionResult = checkRangesIntersection([
            1,
            5,
        ], [
            5,
            10,
        ]);

        expect(checkRangesIntersectionResult).toBe(false);

        const checkRangesIntersectionResult2 = checkRangesIntersection([
            5,
            10,
        ], [
            1,
            5,
        ]);

        expect(checkRangesIntersectionResult2).toBe(false);
    });

    it('should return false when ranges do not intersect', () => {
        const checkRangesIntersectionResult = checkRangesIntersection([
            1,
            5,
        ], [
            6,
            10,
        ]);

        expect(checkRangesIntersectionResult).toBe(false);
        const checkRangesIntersectionResult2 = checkRangesIntersection([
            6,
            10,
        ], [
            1,
            5,
        ]);

        expect(checkRangesIntersectionResult2).toBe(false);
    });
});
