import { useSyncExternalStore } from 'react';

import { ValueSignal } from './ValueSignal';

export function useValueSignal<T>(valueSignal: ValueSignal<T>): T {
    return useSyncExternalStore(
        (cb) => valueSignal.subscribe(cb),
        () => valueSignal.getValue()
    );
}
