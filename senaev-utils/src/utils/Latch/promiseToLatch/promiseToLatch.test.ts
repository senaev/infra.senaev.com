import {
    describe,
    expect,
    test,
    vi,
} from 'vitest';

import { promiseToLatch } from './promiseToLatch';

describe('promiseToLatch', () => {
    test('should not dispatch while promise is pending', () => {
        const latch = promiseToLatch(new Promise(() => {}));

        const isDispatchedResult = latch.isDispatched();

        expect(isDispatchedResult).to.equal(false);
        const value = latch.getValue();

        expect(value).to.equal(undefined);
    });

    test('should dispatch data on resolve', async () => {
        const spy = vi.fn();
        const resolved = Promise.resolve(111);
        const latch = promiseToLatch(resolved);

        latch.subscribe(spy);

        await vi.waitFor(() => {
            const isDispatchedResult = latch.isDispatched();

            expect(isDispatchedResult).to.equal(true);
        });

        const value = latch.getValue();

        expect(value).toEqual({ data: 111 });
        expect(spy.mock.calls).toEqual([[{ data: 111 }]]);
    });

    test('should dispatch error on reject', async () => {
        const error = new Error('nope');
        const spy = vi.fn();
        const rejected = Promise.reject(error);
        const latch = promiseToLatch(rejected);

        latch.subscribe(spy);

        await vi.waitFor(() => {
            const isDispatchedResult = latch.isDispatched();

            expect(isDispatchedResult).to.equal(true);
        });

        const value = latch.getValue();

        expect(value).toEqual({ error });
        expect(spy.mock.calls).toEqual([[{ error }]]);
    });

    test('should call late subscribers immediately with settled value', async () => {
        const resolved = Promise.resolve('done');
        const latch = promiseToLatch(resolved);

        await vi.waitFor(() => {
            const isDispatchedResult = latch.isDispatched();

            expect(isDispatchedResult).to.equal(true);
        });

        const spy = vi.fn();

        latch.subscribe(spy);

        expect(spy.mock.calls).toEqual([[{ data: 'done' }]]);
    });
});
