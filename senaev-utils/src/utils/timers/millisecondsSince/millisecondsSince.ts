import type { Milliseconds } from '../../../types/Time/Milliseconds';

/** The time since `startedAt`, a value of `performance.now()`. Not for `Date.now()` values. */
export function millisecondsSince(startedAt: Milliseconds): Milliseconds {
    return performance.now() - startedAt;
}
