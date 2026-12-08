import {
    describe,
    expect,
    it,
} from 'vitest';

import { createArray } from '../../Array/createArray/createArray';

import { getSampleIndexByStringHash } from './getSampleIndexByStringHash';

describe('getSampleIndexByStringHash', () => {
    it('should return the same index for the same string and maxInteger', () => {
        const str = 'hello world';
        const maxInteger = 10;

        const sampleIndexByStringHash = getSampleIndexByStringHash(str, maxInteger);
        const sampleIndexByStringHash2 = getSampleIndexByStringHash(str, maxInteger);

        expect(sampleIndexByStringHash).toBe(sampleIndexByStringHash2);
    });

    it('should return different indices for different strings', () => {
        const maxInteger = 10;

        const sampleIndexByStringHash = getSampleIndexByStringHash('foo', maxInteger);
        const sampleIndexByStringHash2 = getSampleIndexByStringHash('bar', maxInteger);

        expect(sampleIndexByStringHash).not.toBe(sampleIndexByStringHash2);
    });

    it('should return an index within the range of maxInteger', () => {
        const str = 'test';
        const maxInteger = 5;
        const index = getSampleIndexByStringHash(str, maxInteger);

        expect(index).toBeGreaterThanOrEqual(0);
        expect(index).toBeLessThan(maxInteger);
    });

    it('should handle empty string', () => {
        const maxInteger = 10;

        const sampleIndexByStringHash = getSampleIndexByStringHash('', maxInteger);

        expect(sampleIndexByStringHash).toBe(1);
    });

    it('should handle unicode characters', () => {
        const maxInteger = 10;

        const sampleIndexByStringHash = getSampleIndexByStringHash('😀', maxInteger);
        const sampleIndexByStringHash2 = getSampleIndexByStringHash('😀', maxInteger);

        expect(sampleIndexByStringHash).toBe(sampleIndexByStringHash2);
        const sampleIndexByStringHash3 = getSampleIndexByStringHash('��', maxInteger);
        const sampleIndexByStringHash4 = getSampleIndexByStringHash('😁', maxInteger);

        expect(sampleIndexByStringHash3).not.toBe(sampleIndexByStringHash4);
    });

    it('should handle maxInteger of 1', () => {
        const str = 'test';

        const sampleIndexByStringHash = getSampleIndexByStringHash(str, 1);

        expect(sampleIndexByStringHash).toBe(0);
    });

    it('should handle maxInteger of 0', () => {
        const str = 'test';

        const sampleIndexByStringHash = getSampleIndexByStringHash(str, 0);

        expect(sampleIndexByStringHash).toBe(NaN);
    });

    it('values should be random', () => {
        const expectedValues = [
            3,
            4,
            1,
            2,
            7,
            8,
            5,
            6,
            5,
            6,
            2,
            1,
            0,
            9,
            6,
            5,
            4,
            3,
            0,
            9,
            3,
            4,
            1,
            2,
            7,
            8,
            5,
            6,
            5,
            6,
            4,
            3,
            6,
            5,
            0,
            9,
            2,
            1,
            6,
            5,
            9,
            0,
            1,
            2,
            5,
            6,
            7,
            8,
            1,
            2,
            0,
            9,
            8,
            7,
            6,
            5,
            4,
            3,
            2,
            1,
            3,
            4,
            1,
            2,
            9,
            0,
            7,
            8,
            1,
            2,
            8,
            7,
            0,
            9,
            2,
            1,
            4,
            3,
            0,
            9,
            7,
            8,
            9,
            0,
            1,
            2,
            3,
            4,
            9,
            0,
            6,
            5,
            4,
            3,
            0,
            9,
            8,
            7,
            8,
            7,
        ];

        const result = createArray(100).map((_, i) => {
            const StringResult = String(i);

            return getSampleIndexByStringHash(StringResult, 10);
        });

        expect(result).toEqual(expectedValues);
    });
});
