import {
    describe,
    expect,
    it,
    vi,
} from 'vitest';

import { IsEqualUnion } from '../../../types/IsEqualUnion';
import { ANY_VALUE } from '../../../types/assertions/ANY_VALUE';
import { isTrue } from '../../../types/assertions/isTrue/isTrue';
import { Latch } from '../../Latch/Latch';
import { deepEqual } from '../../Object/deepEqual/deepEqual';
import { Signal } from '../Signal';

import { combineSignalsIntoNewOne } from './combineSignalsIntoNewOne';

describe('combineSignalsIntoNewOne', () => {
    it('should combine value signal considering equality function', () => {
        const firstSignal = new Signal(1);
        const secondSignal = new Signal(2);
        const thirdSignal = new Signal(3);

        let equalityCheckerResult = false;
        const calls: unknown[] = [];
        const equalityChecker = (...args: unknown[]) => {
            calls.push([...args]);

            return equalityCheckerResult;
        };

        const { signal, teardown } = combineSignalsIntoNewOne(
            [
                firstSignal,
                secondSignal,
                thirdSignal,
            ],
            (a, b, c) => {
                return a + b + c;
            },
            equalityChecker
        );

        const value = signal.getValue();

        expect(value).toEqual(6);
        expect(calls.length).toEqual(0);

        thirdSignal.dispatch(66);

        const value2 = signal.getValue();

        expect(value2).toEqual(69);
        expect(calls).toEqual([
            [
                6,
                69,
            ],
        ]);

        equalityCheckerResult = true;

        firstSignal.dispatch(11);

        const value3 = signal.getValue();

        expect(value3).toStrictEqual(69);
        expect(calls).toEqual([
            [
                6,
                69,
            ],
            [
                69,
                79,
            ],
        ]);

        equalityCheckerResult = false;

        firstSignal.dispatch(12);

        const value4 = signal.getValue();

        expect(value4).toStrictEqual(80);
        expect(calls).toEqual([
            [
                6,
                69,
            ],
            [
                69,
                79,
            ],
            [
                69,
                80,
            ],
        ]);

        // Nothing happens after teardown is called
        teardown();
        firstSignal.dispatch(666);
        firstSignal.dispatch(666);

        const value5 = signal.getValue();

        expect(value5).toStrictEqual(80);
        expect(calls).toEqual([
            [
                6,
                69,
            ],
            [
                69,
                79,
            ],
            [
                69,
                80,
            ],
        ]);
    });

    it('is able to combine only one signal', () => {
        const spy = vi.fn();
        const originalSignal = new Signal<number[]>([
            1,
            2,
            3,
            4,
            5,
        ], deepEqual);

        function isArraySumEven(arr: number[]) {
            return arr.reduce((prev, curr) => {
                return prev + curr;
            }, 0) % 2 === 0;
        }

        const { signal, teardown } = combineSignalsIntoNewOne([originalSignal], isArraySumEven);

        signal.subscribe(spy);

        const value3 = signal.getValue();

        expect(value3).toEqual(false);
        expect(spy.mock.calls.length).toEqual(0);

        originalSignal.dispatch([
            1,
            2,
            3,
            4,
            5,
        ]);

        const value4 = signal.getValue();

        expect(value4).toEqual(false);
        expect(spy.mock.calls.length).toEqual(0);

        originalSignal.dispatch([1]);

        const value5 = signal.getValue();

        expect(value5).toEqual(false);
        expect(spy.mock.calls.length).toEqual(0);

        originalSignal.dispatch([
            1,
            2,
            3,
            4,
        ]);

        const value = signal.getValue();

        expect(value).toEqual(true);
        expect(spy.mock.calls.length).toEqual(1);

        teardown();

        originalSignal.dispatch([1]);

        const value2 = signal.getValue();

        expect(value2).toEqual(true);
        expect(spy.mock.calls.length).toEqual(1);
    });

    it('should pass undefined into combinator for a latch that is not dispatched yet', () => {
        const spy = vi.fn();
        const numberSignal = new Signal(1);
        const stringLatch = new Latch<string>();

        const { signal, teardown } = combineSignalsIntoNewOne(
            [
                numberSignal,
                stringLatch,
            ],
            (a, b) => {
                isTrue(ANY_VALUE as IsEqualUnion<typeof a, number>);
                isTrue(ANY_VALUE as IsEqualUnion<typeof b, string | undefined>);

                return `${a}-${b ?? 'pending'}`;
            }
        );

        signal.subscribe(spy);

        const value4 = signal.getValue();

        expect(value4).toEqual('1-pending');

        numberSignal.dispatch(2);

        const value5 = signal.getValue();

        expect(value5).toEqual('2-pending');

        stringLatch.dispatch('ready');

        const value = signal.getValue();

        expect(value).toEqual('2-ready');
        expect(spy.mock.calls.length).toEqual(2);

        // A Latch fires only once, further dispatch calls are ignored
        stringLatch.dispatch('again');

        const value2 = signal.getValue();

        expect(value2).toEqual('2-ready');
        expect(spy.mock.calls.length).toEqual(2);

        teardown();

        numberSignal.dispatch(3);

        const value3 = signal.getValue();

        expect(value3).toEqual('2-ready');
        expect(spy.mock.calls.length).toEqual(2);
    });

    it('should take the value of an already dispatched latch without emitting on setup', () => {
        const spy = vi.fn();
        const latch = new Latch<number>();

        latch.dispatch(41);

        const { signal } = combineSignalsIntoNewOne([latch], (a) => {
            return (a ?? 0) + 1;
        });

        signal.subscribe(spy);

        const value = signal.getValue();

        expect(value).toEqual(42);
        expect(spy.mock.calls.length).toEqual(0);
    });

    it('should combine latches only', () => {
        const firstLatch = new Latch<number>();
        const secondLatch = new Latch<number>();

        const { signal } = combineSignalsIntoNewOne(
            [
                firstLatch,
                secondLatch,
            ],
            (a, b) => {
                return (a === undefined || b === undefined ? undefined : a + b);
            }
        );

        const value2 = signal.getValue();

        expect(value2).toEqual(undefined);

        firstLatch.dispatch(1);

        const value3 = signal.getValue();

        expect(value3).toEqual(undefined);

        secondLatch.dispatch(2);

        const value = signal.getValue();

        expect(value).toEqual(3);
    });
});
