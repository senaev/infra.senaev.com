import {
    describe, expect, it,
} from 'vitest';

import { collectIntegerSequences } from './collectIntegerSequences';

describe('collectIntegerSequences', () => {
    it('should handle empty array', () => {
        const integerSequences = collectIntegerSequences([]);

        expect(integerSequences).toEqual([]);
    });

    it('should handle single number', () => {
        const integerSequences = collectIntegerSequences([1]);

        expect(integerSequences).toEqual([
            {
                start: 1,
                length: 1,
            },
        ]);
    });

    it('should handle consecutive numbers', () => {
        const integerSequences = collectIntegerSequences([
            1,
            2,
            3,
            4,
            5,
        ]);

        expect(integerSequences).toEqual([
            {
                start: 1,
                length: 5,
            },
        ]);
    });

    it('should handle non-consecutive numbers', () => {
        const integerSequences = collectIntegerSequences([
            1,
            3,
            5,
            7,
        ]);

        expect(integerSequences).toEqual([
            {
                start: 1,
                length: 1,
            },
            {
                start: 3,
                length: 1,
            },
            {
                start: 5,
                length: 1,
            },
            {
                start: 7,
                length: 1,
            },
        ]);
    });

    it('should handle mixed sequences', () => {
        const integerSequences = collectIntegerSequences([
            1,
            2,
            3,
            5,
            6,
            8,
            9,
            10,
        ]);

        expect(integerSequences).toEqual([
            {
                start: 1,
                length: 3,
            },
            {
                start: 5,
                length: 2,
            },
            {
                start: 8,
                length: 3,
            },
        ]);
    });

    it('should handle negative numbers', () => {
        const integerSequences = collectIntegerSequences([
            -3,
            -2,
            -1,
            0,
            1,
            2,
        ]);

        expect(integerSequences).toEqual([
            {
                start: -3,
                length: 6,
            },
        ]);
    });
});
