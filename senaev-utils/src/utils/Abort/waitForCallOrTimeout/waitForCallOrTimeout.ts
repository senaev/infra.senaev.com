import type { Milliseconds } from '../../../types/Time/Milliseconds';
import { abortableTimeout } from '../abortableTimeout/abortableTimeout';

/** Resolves when `subscribe` calls its listener, after `timeout`, or when `signal` aborts. Never rejects. */
export async function waitForCallOrTimeout({
    subscribe, timeout, signal,
}: {
    /** Returns the function that removes the listener. */
    subscribe: (listener: VoidFunction) => VoidFunction;
    timeout: Milliseconds;
    signal: AbortSignal;
}): Promise<void> {
    const called = new AbortController();
    const unsubscribe = subscribe(() => called.abort());
    const waitingSignal = AbortSignal.any([
        signal,
        called.signal,
    ]);

    await abortableTimeout(timeout, waitingSignal);
    unsubscribe();
}
