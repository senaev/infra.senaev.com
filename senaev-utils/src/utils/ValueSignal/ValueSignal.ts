import type { SubscribableValue } from '../../types/SubscribableValue';

import type { ValueSignalCallback } from './ValueSignalCallback';

/**
 * EventEmitter with consistent value, alternative to BehaviorSubject from RxJS
 *
 * This class has been designed on a base of SolidJS reactive signal pattern https://www.solidjs.com/docs/latest/api#createsignal
 * and signal-js EventEmitter library https://www.npmjs.com/package/signal-js
 *
 * Allows to create and combine business logic into reactive ValueSignals and use them in React.context via useValueSignal hook
 */
export class ValueSignal<T> implements SubscribableValue<T> {
    private readonly callbacks: Set<ValueSignalCallback<T>> = new Set<ValueSignalCallback<T>>();

    public constructor(
        private _value: T,
        private readonly checkToEqualFunction: (currentValue: T, nextValue: T) => boolean = (currentValue, nextValue) =>
            currentValue === nextValue
    ) { }

    public getValue(): T {
        return this._value;
    }

    public subscribe(callback: ValueSignalCallback<T>): VoidFunction {
        this.callbacks.add(callback);

        return () => {
            this.unsubscribe(callback);
        };
    }

    public dispatch(nextValue: T): void {
        if (this.checkToEqualFunction(this._value, nextValue)) {
            return;
        }

        this._value = nextValue;

        for (const callback of this.callbacks.values()) {
            callback(nextValue);
        }
    }

    public unsubscribe(callback: ValueSignalCallback<T>): void {
        this.callbacks.delete(callback);
    }
}
