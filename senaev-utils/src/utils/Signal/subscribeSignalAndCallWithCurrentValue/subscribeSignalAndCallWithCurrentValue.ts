import { Signal } from '../Signal';

export function subscribeSignalAndCallWithCurrentValue<T>(signal: Signal<T>, callback: (value: T) => void): VoidFunction {
    const value = signal.getValue();

    callback(value);

    return signal.subscribe(callback);
}
