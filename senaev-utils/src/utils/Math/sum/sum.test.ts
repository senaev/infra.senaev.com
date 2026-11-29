import {
    describe, expect, it,
} from 'vitest';

import { sum } from './sum';

describe('sum', () => {
    it('can get the sum of two numbers', () => {
        const sumResult = sum([
            1,
            2,
        ]);

        expect(sumResult).toBe(3);
    });

    it('the sum of no numbers is zero', () => {
        const sumResult = sum([]);

        expect(sumResult).toBe(0);
    });

    it('returns NaN if a non-number is given', () => {
        const sumResult = sum([
            1,
            null as unknown as number,
        ]);
        const isNaNResult = Number.isNaN(sumResult);

        expect(isNaNResult);
        const sumResult2 = sum([
            null as unknown as number,
            1,
        ]);
        const isNaNResult2 = Number.isNaN(sumResult2);

        expect(isNaNResult2);
        const sumResult3 = sum([
            1,
            2,
            null as unknown as number,
        ]);
        const isNaNResult3 = Number.isNaN(sumResult3);

        expect(isNaNResult3);
        const sumResult4 = sum([
            1,
            2,
            true as unknown as number,
        ]);
        const isNaNResult4 = Number.isNaN(sumResult4);

        expect(isNaNResult4);
    });
});
