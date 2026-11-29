import { EventEmitter } from 'node:events';
import type { ServerResponse } from 'node:http';

import {
    afterEach, expect, it, vi,
} from 'vitest';

import { ResourceReadGate } from './ResourceReadGate';

function response() {
    const result = new EventEmitter() as EventEmitter & { destroy: () => void };

    result.destroy = () => {
        result.emit('close');
    };

    return result as unknown as ServerResponse;
}

afterEach(() => {
    return vi.useRealTimers();
});

it('holds admission until both work and response finish, then admits another transfer', () => {
    const gate = new ResourceReadGate();
    const first = response();
    const transfer = gate.begin(first, 60_000);

    expect(transfer).not.toBeNull();
    transfer?.finish();
    const responseResult = response();
    const beginResult = gate.begin(responseResult, 60_000);

    expect(beginResult).toBeNull();
    first.emit('finish');
    const second = response();
    const next = gate.begin(second, 60_000);

    expect(next).not.toBeNull();
    second.emit('finish');
    const responseResult2 = response();
    const beginResult2 = gate.begin(responseResult2, 60_000);

    expect(beginResult2).toBeNull();
    next?.finish();
});

it('aborts disconnected work but holds admission until it actually stops', () => {
    const gate = new ResourceReadGate();
    const first = response();
    const transfer = gate.begin(first, 60_000);

    first.emit('close');
    expect(transfer?.signal.aborted).toBe(true);
    const responseResult = response();
    const beginResult = gate.begin(responseResult, 60_000);

    expect(beginResult).toBeNull();
    transfer?.finish();
    const second = response();
    const next = gate.begin(second, 60_000);

    expect(next).not.toBeNull();
    next?.finish();
    second.emit('finish');
});

it('times out stalled transfers and clears admission only after work stops', () => {
    vi.useFakeTimers();
    const gate = new ResourceReadGate();
    const first = response();
    const transfer = gate.begin(first, 100);

    vi.advanceTimersByTime(100);
    expect(transfer?.signal.aborted).toBe(true);
    const responseResult = response();
    const beginResult = gate.begin(responseResult, 100);

    expect(beginResult).toBeNull();
    transfer?.finish();
    const timerCount = vi.getTimerCount();

    expect(timerCount).toBe(0);
});
