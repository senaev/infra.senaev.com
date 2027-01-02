import { ValueSignal } from '../ValueSignal';

export function subscribeValueSignalAndCallWithCurrentValue<T>(valueSignal: ValueSignal<T>, callback: (value: T) => void): VoidFunction {
    const value = valueSignal.getValue();

    callback(value);

    return valueSignal.subscribe(callback);
}
