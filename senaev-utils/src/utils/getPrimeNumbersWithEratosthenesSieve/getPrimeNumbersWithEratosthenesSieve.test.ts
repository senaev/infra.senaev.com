import {
    describe, expect, it,
} from 'vitest';

import { getPrimeNumbersWithEratosthenesSieve } from './getPrimeNumbersWithEratosthenesSieve';

describe('getPrimeNumbersWithEratosthenesSieve', () => {
    it('get primes', () => {
        const primeNumbersWithEratosthenesSieve = getPrimeNumbersWithEratosthenesSieve(0);

        expect(primeNumbersWithEratosthenesSieve).toStrictEqual([]);
        const primeNumbersWithEratosthenesSieve2 = getPrimeNumbersWithEratosthenesSieve(1);

        expect(primeNumbersWithEratosthenesSieve2).toStrictEqual([]);
        const primeNumbersWithEratosthenesSieve3 = getPrimeNumbersWithEratosthenesSieve(2);

        expect(primeNumbersWithEratosthenesSieve3).toStrictEqual([2]);
        const primeNumbersWithEratosthenesSieve4 = getPrimeNumbersWithEratosthenesSieve(3);

        expect(primeNumbersWithEratosthenesSieve4).toStrictEqual([
            2,
            3,
        ]);
        const primeNumbersWithEratosthenesSieve5 = getPrimeNumbersWithEratosthenesSieve(7);

        expect(primeNumbersWithEratosthenesSieve5).toStrictEqual([
            2,
            3,
            5,
            7,
        ]);
        const primeNumbersWithEratosthenesSieve6 = getPrimeNumbersWithEratosthenesSieve(100);

        expect(primeNumbersWithEratosthenesSieve6).toStrictEqual([
            2,
            3,
            5,
            7,
            11,
            13,
            17,
            19,
            23,
            29,
            31,
            37,
            41,
            43,
            47,
            53,
            59,
            61,
            67,
            71,
            73,
            79,
            83,
            89,
            97,
        ]);

        const primesOf700_000 = getPrimeNumbersWithEratosthenesSieve(700_000);

        expect(primesOf700_000.length).toBe(56543);
    });
});
