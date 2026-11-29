import {
    describe,
    expect,
    it,
} from 'vitest';

import { createArray } from '../../Array/createArray/createArray';

import { fnv1a } from './fnv1a';

describe('fnv1a', () => {
    it('should return the same hash for the same string', () => {
        const str = 'hello world';

        const fnv1aResult = fnv1a(str);
        const fnv1aResult2 = fnv1a(str);

        expect(fnv1aResult).toBe(fnv1aResult2);
    });

    it('should return different hashes for different strings', () => {
        const fnv1aResult = fnv1a('foo');
        const fnv1aResult2 = fnv1a('bar');

        expect(fnv1aResult).not.toBe(fnv1aResult2);
    });

    it('should return a number for any string', () => {
        expect(typeof fnv1a('test')).toBe('bigint');
    });

    it('should handle empty string', () => {
        const fnv1aResult = fnv1a('');

        expect(fnv1aResult).toBe(0x811c9dc5n);
    });

    it('should handle unicode characters', () => {
        const fnv1aResult = fnv1a('😀');
        const fnv1aResult2 = fnv1a('😀');

        expect(fnv1aResult).toBe(fnv1aResult2);
        const fnv1aResult3 = fnv1a('😀');
        const fnv1aResult4 = fnv1a('😁');

        expect(fnv1aResult3).not.toBe(fnv1aResult4);
    });

    it('should match known FNV-1a hash for "hello"', () => {
    // Precomputed FNV-1a 32-bit hash for "hello" with offset 0x811c9dc5
        const fnv1aResult = fnv1a('hello');

        expect(fnv1aResult).toBe(1335831723n);
    });

    it('should match known FNV-1a hash for "world"', () => {
        const fnv1aResult = fnv1a('world');

        expect(fnv1aResult).toBe(933488787n);
    });

    it('should make different results for similar strings', () => {
        const SMALL_NUMBER_EXPECTATIONS = [
            890022063,
            873244444,
            923577301,
            906799682,
            822911587,
            806133968,
            856466825,
            839689206,
            1024243015,
            1007465396,
        ];

        const mappedItems2 = createArray(10).map((_, i) => {
            const StringResult = String(i);
            const fnv1aResult = fnv1a(StringResult);

            return Number(fnv1aResult);
        });

        expect(mappedItems2)
            .toEqual(SMALL_NUMBER_EXPECTATIONS);

        const BIG_NUMBER_EXPECTATIONS = [
            1058825284,
            1075602903,
            1092380522,
            1109158141,
            991714808,
            1008492427,
            1025270046,
            1042047665,
            924604332,
            941381951,
        ];

        const mappedItems3 = createArray(10).map((_, i) => {
            const StringResult = String(1_000_000_000 + i);
            const fnv1aResult = fnv1a(StringResult);

            return Number(fnv1aResult);
        });

        expect(mappedItems3)
            .toEqual(BIG_NUMBER_EXPECTATIONS);

        const STRING_EXPECTATIONS = [
            527626686,
            544404305,
            494071448,
            510849067,
            594737162,
            611514781,
            561181924,
            577959543,
            393405734,
            410183353,
        ];

        const mappedItems = createArray(10).map((_, i) => {
            const fnv1aResult = fnv1a(`hello! ${i}`);

            return Number(fnv1aResult);
        });

        expect(mappedItems)
            .toEqual(STRING_EXPECTATIONS);
    });
});
