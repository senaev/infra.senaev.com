import {
    describe, expect, it,
} from 'vitest';

import { mean } from './mean';

describe('mean', () => {
    it('can get the mean of two numbers', () => {
        const meanResult = mean([
            1,
            2,
        ]);

        expect(meanResult).toBe(1.5);
    });

    it('can get the mean of one number', () => {
        const meanResult = mean([1]);

        expect(meanResult).toBe(1);
    });

    it('an empty list has no average', () => {
        expect(() => {
            mean([]);
        }).toThrow('mean requires at least one data point');
    });
});
