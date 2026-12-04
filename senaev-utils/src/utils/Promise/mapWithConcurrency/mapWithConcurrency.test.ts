import {
    describe, expect, it,
} from 'vitest';

import { mapWithConcurrency } from './mapWithConcurrency';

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

describe('mapWithConcurrency', () => {
    it('keeps at most the given number of calls running and returns the results in order', async () => {
        const deferreds = [
            createDeferred<string>(),
            createDeferred<string>(),
            createDeferred<string>(),
        ];
        const started: number[] = [];
        const result = mapWithConcurrency([
            'a',
            'b',
            'c',
        ], 2, (_item, index) => {
            started.push(index);

            return deferreds[index]!.promise;
        });

        await flush();
        expect(started).toEqual([
            0,
            1,
        ]);

        // The second call ends first: the third starts in its place, and the order is kept.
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

    it('starts no new calls after one rejects, and rejects with its error', async () => {
        const deferreds = [
            createDeferred<string>(),
            createDeferred<string>(),
        ];
        const started: number[] = [];
        const result = mapWithConcurrency([
            'a',
            'b',
            'c',
        ], 1, (_item, index) => {
            started.push(index);

            return deferreds[index]!.promise;
        });
        const failure = expect(result).rejects.toThrow('read failed');

        deferreds[0]!.reject(new Error('read failed'));

        await failure;
        expect(started).toEqual([0]);
    });

    it('returns an empty list for no items', async () => {
        const result = await mapWithConcurrency([], 4, () => Promise.resolve(1));

        expect(result).toEqual([]);
    });

    it('refuses a concurrency that is not a positive integer', () => {
        expect(() => mapWithConcurrency([1], 0, () => Promise.resolve(1))).toThrow('positive integer');
    });
});
