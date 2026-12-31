import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { millisecondsSince } from './millisecondsSince';

describe('millisecondsSince', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('returns the time that passed since the start', () => {
        const startedAt = performance.now();

        vi.advanceTimersByTime(1500);
        const elapsed = millisecondsSince(startedAt);

        expect(elapsed).toBe(1500);
    });
});
