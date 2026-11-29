import {
    describe,
    expect,
    it,
} from 'vitest';

import type { RangeTuple } from '../../../types/RangeTuple';

import { getDistanceToRange } from './getDistanceToRange';

describe('getDistanceToRange', () => {
    it('should return 0 when value is within the range', () => {
        const range: RangeTuple<number> = [
            1,
            5,
        ];

        const distanceToRange3 = getDistanceToRange(range, 1);

        expect(distanceToRange3).toBe(0);
        const distanceToRange = getDistanceToRange(range, 3);

        expect(distanceToRange).toBe(0);
        const distanceToRange2 = getDistanceToRange(range, 5);

        expect(distanceToRange2).toBe(0);
    });

    it('should return 0 when value is at range boundaries', () => {
        const range: RangeTuple<number> = [
            10,
            20,
        ];

        const distanceToRange2 = getDistanceToRange(range, 10);

        expect(distanceToRange2).toBe(0);
        const distanceToRange = getDistanceToRange(range, 20);

        expect(distanceToRange).toBe(0);
    });

    it('should return positive distance when value is below range', () => {
        const range: RangeTuple<number> = [
            5,
            10,
        ];

        const distanceToRange3 = getDistanceToRange(range, 0);

        expect(distanceToRange3).toBe(5);
        const distanceToRange = getDistanceToRange(range, 2);

        expect(distanceToRange).toBe(3);
        const distanceToRange2 = getDistanceToRange(range, 4);

        expect(distanceToRange2).toBe(1);
    });

    it('should return positive distance when value is above range', () => {
        const range: RangeTuple<number> = [
            5,
            10,
        ];

        const distanceToRange2 = getDistanceToRange(range, 11);

        expect(distanceToRange2).toBe(-1);
        const distanceToRange = getDistanceToRange(range, 15);

        expect(distanceToRange).toBe(-5);
        const distanceToRange3 = getDistanceToRange(range, 100);

        expect(distanceToRange3).toBe(-90);
    });

    it('should handle negative ranges', () => {
        const range: RangeTuple<number> = [
            -10,
            -5,
        ];

        // Value within range
        const distanceToRange7 = getDistanceToRange(range, -10);

        expect(distanceToRange7).toBe(0);
        const distanceToRange = getDistanceToRange(range, -7);

        expect(distanceToRange).toBe(0);
        const distanceToRange2 = getDistanceToRange(range, -5);

        expect(distanceToRange2).toBe(0);

        // Value below range
        const distanceToRange5 = getDistanceToRange(range, -15);

        expect(distanceToRange5).toBe(5);
        const distanceToRange4 = getDistanceToRange(range, -12);

        expect(distanceToRange4).toBe(2);

        // Value above range
        const distanceToRange6 = getDistanceToRange(range, -4);

        expect(distanceToRange6).toBe(-1);
        const distanceToRange3 = getDistanceToRange(range, 0);

        expect(distanceToRange3).toBe(-5);
    });

    it('should handle ranges crossing zero', () => {
        const range: RangeTuple<number> = [
            -5,
            5,
        ];

        // Value within range
        const distanceToRange6 = getDistanceToRange(range, -5);

        expect(distanceToRange6).toBe(0);
        const distanceToRange = getDistanceToRange(range, 0);

        expect(distanceToRange).toBe(0);
        const distanceToRange2 = getDistanceToRange(range, 5);

        expect(distanceToRange2).toBe(0);

        // Value below range
        const distanceToRange7 = getDistanceToRange(range, -10);

        expect(distanceToRange7).toBe(5);
        const distanceToRange3 = getDistanceToRange(range, -7);

        expect(distanceToRange3).toBe(2);

        // Value above range
        const distanceToRange5 = getDistanceToRange(range, 7);

        expect(distanceToRange5).toBe(-2);
        const distanceToRange4 = getDistanceToRange(range, 10);

        expect(distanceToRange4).toBe(-5);
    });

    it('should handle single-point ranges', () => {
        const range: RangeTuple<number> = [
            5,
            5,
        ];

        const distanceToRange2 = getDistanceToRange(range, 5);

        expect(distanceToRange2).toBe(0);
        const distanceToRange = getDistanceToRange(range, 3);

        expect(distanceToRange).toBe(2);
        const distanceToRange3 = getDistanceToRange(range, 7);

        expect(distanceToRange3).toBe(-2);
    });

    it('should handle decimal values', () => {
        const range: RangeTuple<number> = [
            1.5,
            3.7,
        ];

        // Value within range
        const distanceToRange6 = getDistanceToRange(range, 1.5);

        expect(distanceToRange6).toBe(0);
        const distanceToRange = getDistanceToRange(range, 2.6);

        expect(distanceToRange).toBe(0);
        const distanceToRange2 = getDistanceToRange(range, 3.7);

        expect(distanceToRange2).toBe(0);

        // Value below range
        const distanceToRange5 = getDistanceToRange(range, 0.5);

        expect(distanceToRange5).toBe(1);
        const distanceToRange3 = getDistanceToRange(range, 1.2);

        expect(distanceToRange3).toBe(0.30000000000000004);

        // Value above range
        const distanceToRange7 = getDistanceToRange(range, 4.0);

        expect(distanceToRange7).toBe(-0.2999999999999998);
        const distanceToRange4 = getDistanceToRange(range, 5.5);

        expect(distanceToRange4).toBe(-1.7999999999999998);
    });

    it('should handle very large numbers', () => {
        const range: RangeTuple<number> = [
            1000000,
            2000000,
        ];

        const distanceToRange3 = getDistanceToRange(range, 1000000);

        expect(distanceToRange3).toBe(0);
        const distanceToRange = getDistanceToRange(range, 1500000);

        expect(distanceToRange).toBe(0);
        const distanceToRange2 = getDistanceToRange(range, 2000000);

        expect(distanceToRange2).toBe(0);
        const distanceToRange4 = getDistanceToRange(range, 500000);

        expect(distanceToRange4).toBe(500000);
        const distanceToRange5 = getDistanceToRange(range, 3000000);

        expect(distanceToRange5).toBe(-1000000);
    });

    it('should handle very small numbers', () => {
        const range: RangeTuple<number> = [
            0.0001,
            0.0002,
        ];

        const distanceToRange2 = getDistanceToRange(range, 0.0001);

        expect(distanceToRange2).toBe(0);
        const distanceToRange3 = getDistanceToRange(range, 0.00015);

        expect(distanceToRange3).toBe(0);
        const distanceToRange = getDistanceToRange(range, 0.0002);

        expect(distanceToRange).toBe(0);
        const distanceToRange4 = getDistanceToRange(range, 0.00005);

        expect(distanceToRange4).toBe(0.00005);
        const distanceToRange5 = getDistanceToRange(range, 0.0003);

        expect(distanceToRange5).toBe(-0.00009999999999999996);
    });
});
