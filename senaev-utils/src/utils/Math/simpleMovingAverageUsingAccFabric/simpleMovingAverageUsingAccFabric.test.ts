import {
    describe, expect, it,
} from 'vitest';

import { isNumber } from '../../../types/Number/Number';

import { simpleMovingAverageUsingAccFabric } from './simpleMovingAverageUsingAccFabric';

describe('simpleMovingAverageFabric', () => {
    it('should return a function that calculates the simple moving average for latest values', () => {
        const fabric = simpleMovingAverageUsingAccFabric(3);

        const fabricResult2 = fabric(1);

        expect(fabricResult2).toBe(undefined);
        const fabricResult = fabric(2);

        expect(fabricResult).toBe(undefined);
        const actual = Array.from({ length: 9997 }, (_, index) => {
            return fabric(index + 3);
        });

        const items = Array.from({ length: 9997 }, (_, index) => {
            return index + 2;
        });

        expect(actual).toEqual(items);
    });

    it('should consider window size', () => {
        const fabric = simpleMovingAverageUsingAccFabric(5);

        const result: (number | undefined)[] = [];

        for (let i = 4; i > -10; i--) {
            const fabricResult = fabric(i);

            result.push(fabricResult);
        }

        expect(result).toEqual([
            undefined,
            undefined,
            undefined,
            undefined,
            1.9999999999999998,
            0.9999999999999998,
            -2.220446049250313e-16,
            -1.0000000000000002,
            -2,
            -3,
            -4,
            -5,
            -6,
            -7,
        ]);
    });

    it('should consider window size', () => {
        const fabric = simpleMovingAverageUsingAccFabric(1);

        for (let i = 1000; i < 1010; i++) {
            const fabricResult = fabric(i);

            expect(fabricResult).toBe(i);
        }
    });

    it('can calculate big windows', () => {
        const fabric = simpleMovingAverageUsingAccFabric(10_001);

        const results = Array.from({ length: 20_000 }, (_, index) => {
            return fabric(index);
        });

        const allMatch = results.slice(0, 10_000).every((value) => {
            return value === undefined;
        });

        expect(allMatch).toBe(true);
        const allMatch2 = results.slice(10_000).every((value, index) => {
            return isNumber(value) && Math.abs(value - (index + 5000)) <= 1e-10;
        });

        expect(allMatch2).toBe(true);
    });
});
