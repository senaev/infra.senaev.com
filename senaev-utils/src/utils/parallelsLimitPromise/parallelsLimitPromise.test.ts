import {
    describe, expect, it,
} from 'vitest';

import type { PositiveInteger } from '../../types/Number/PositiveInteger';

import { parallelsLimitPromise } from '.';

/** A promise with its resolve and reject, to finish each call when the test says so. */
function createDeferred<T>() {
    let resolve: (value: T) => void = () => {};
    let reject: (error: Error) => void = () => {};
    const promise = new Promise<T>((onResolve, onReject) => {
        resolve = onResolve;
        reject = onReject;
    });

    return {
        promise,
        resolve,
        reject,
    };
}

/** Lets the pending promise callbacks run. */
function flush(): Promise<void> {
    return new Promise((resolve) => setImmediate(resolve));
}

const ONE = 1 as PositiveInteger;
const TWO = 2 as PositiveInteger;

describe('parallelsLimitPromise', () => {
    it('keeps at most the given number of functions running and returns the results in order', async () => {
        const deferreds = [
            createDeferred<string>(),
            createDeferred<string>(),
            createDeferred<string>(),
        ];
        const started: number[] = [];
        const functions = deferreds.map((deferred, index) => () => {
            started.push(index);

            return deferred.promise;
        });
        const result = parallelsLimitPromise(functions, TWO);

        await flush();
        expect(started).toEqual([
            0,
            1,
        ]);

        // The second function ends first: the third starts in its place, and the order is kept.
        deferreds[1]!.resolve('B');
        await flush();
        expect(started).toEqual([
            0,
            1,
            2,
        ]);

        deferreds[2]!.resolve('C');
        deferreds[0]!.resolve('A');

        await expect(result).resolves.toEqual([
            'A',
            'B',
            'C',
        ]);
    });

    it('starts no new function after one rejects, and rejects with its error', async () => {
        const deferreds = [
            createDeferred<string>(),
            createDeferred<string>(),
        ];
        const started: number[] = [];
        const functions = deferreds.map((deferred, index) => () => {
            started.push(index);

            return deferred.promise;
        });
        const result = parallelsLimitPromise(functions, ONE);
        const failure = expect(result).rejects.toThrow('read failed');

        deferreds[0]!.reject(new Error('read failed'));

        await failure;
        expect(started).toEqual([0]);
    });

    it('returns an empty list for no functions', async () => {
        const result = await parallelsLimitPromise([], TWO);

        expect(result).toEqual([]);
    });
});
