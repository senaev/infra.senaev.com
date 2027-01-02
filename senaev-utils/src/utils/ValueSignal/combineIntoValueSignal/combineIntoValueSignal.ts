import { SubscribableValue } from '../../../types/SubscribableValue';
import { Latch } from '../../Latch/Latch';
import { ValueSignal } from '../ValueSignal';

export type CombineIntoValueSignalResult<T> = {
    valueSignal: ValueSignal<T>;
    teardown: VoidFunction;
};

/**
 * The value that a source passes to the combinator
 *
 * A ValueSignal always has a value, a Latch has no value before dispatch,
 * so the Latch position is widened to `T | undefined`
 */
type CombineSourceValue<S> = S extends ValueSignal<infer T>
    ? T
    : S extends Latch<infer T>
        ? T | undefined
        : S extends SubscribableValue<infer T>
            ? T | undefined
            : never;

type CombineSourceValues<S extends readonly SubscribableValue<unknown>[]> = {
    [K in keyof S]: CombineSourceValue<S[K]>;
};

/**
 * Collects the values of several ValueSignals and Latches into one derived ValueSignal
 *
 * A Latch that was not dispatched yet passes `undefined` to the combinator,
 * and after dispatch it stops affecting the result, because it fires only once
 */
export function combineIntoValueSignal<const S extends readonly SubscribableValue<unknown>[], T>(
    sources: S,
    combinator: (...values: CombineSourceValues<S>) => T,
    checkToEqualFunction?: (currentValue: T, nextValue: T) => boolean
): CombineIntoValueSignalResult<T> {
    const getAllValues = () => sources.map((source) => source.getValue()) as CombineSourceValues<S>;

    const initialValues = getAllValues();
    const combinedSignal = new ValueSignal(combinator(...initialValues), checkToEqualFunction);

    const unsubscribeFunctions: VoidFunction[] = sources.map((source) =>
        source.subscribe(() => {
            const allValues = getAllValues();
            const combinedValue = combinator(...allValues);

            combinedSignal.dispatch(combinedValue);
        }));

    return {
        valueSignal: combinedSignal,
        teardown() {
            unsubscribeFunctions.forEach((unsubscribeFunction) => {
                unsubscribeFunction();
            });
        },
    };
}
