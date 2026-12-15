import {
    afterEach, beforeEach, expect, it, vi,
} from 'vitest';

import { abortableTimeout } from './abortableTimeout';

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

it('resolves when the time has passed, and not before', async () => {
    const abortController = new AbortController();
    let resolved = false;
    const timeout = abortableTimeout(1_000, abortController.signal).then(() => {
        resolved = true;
    });

    await vi.advanceTimersByTimeAsync(999);
    expect(resolved).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await timeout;

    expect(resolved).toBe(true);
});

it('resolves at once when the signal aborts, and clears its timer', async () => {
    const abortController = new AbortController();
    const timeout = abortableTimeout(60_000, abortController.signal);

    abortController.abort();
    await timeout;

    const timerCount = vi.getTimerCount();

    expect(timerCount).toBe(0);
});

it('resolves at once for a signal that is already aborted', async () => {
    const abortedSignal = AbortSignal.abort();
    const timeout = abortableTimeout(60_000, abortedSignal);

    await timeout;

    const timerCount = vi.getTimerCount();

    expect(timerCount).toBe(0);
});

it('leaves no abort listener behind after the time has passed', async () => {
    const abortController = new AbortController();
    const removeListener = vi.spyOn(abortController.signal, 'removeEventListener');
    const timeout = abortableTimeout(1_000, abortController.signal);

    await vi.advanceTimersByTimeAsync(1_000);
    await timeout;

    const anyFunction = expect.any(Function);

    expect(removeListener).toHaveBeenCalledWith('abort', anyFunction);
});
