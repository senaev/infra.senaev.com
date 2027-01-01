import {
    afterEach, beforeEach, expect, it, vi,
} from 'vitest';

import { waitForCallOrTimeout } from './waitForCallOrTimeout';

const listeners = new Set<VoidFunction>();
let controller: AbortController;
let resolved: boolean;

beforeEach(() => {
    vi.useFakeTimers();
    listeners.clear();
    controller = new AbortController();
    resolved = false;
    void waitForCallOrTimeout({
        subscribe: (listener) => {
            listeners.add(listener);

            return () => listeners.delete(listener);
        },
        timeout: 1000,
        signal: controller.signal,
    }).then(() => {
        resolved = true;
    });
});

afterEach(() => {
    vi.useRealTimers();
});

it.each([
    {
        name: 'the listener is called',
        finish: () => listeners.forEach((listener) => listener()),
    },
    {
        name: 'the signal aborts',
        finish: () => controller.abort(),
    },
    {
        name: 'the time has passed',
        finish: () => vi.advanceTimersByTime(1),
    },
])('resolves and removes the listener when $name', async ({ finish }) => {
    await vi.advanceTimersByTimeAsync(999);
    expect(resolved).toBe(false);

    finish();
    await vi.advanceTimersByTimeAsync(0);

    expect(resolved).toBe(true);
    expect(listeners.size).toBe(0);
});
