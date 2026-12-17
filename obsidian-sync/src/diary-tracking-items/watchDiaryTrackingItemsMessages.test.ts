import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import type { UnixTimeMs } from 'senaev-utils/src/types/Time/UnixTimeMs';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { type DiaryTrackingItemsMessageWatch, watchDiaryTrackingItemsMessages } from './watchDiaryTrackingItemsMessages';

const INTERVAL_MS = 5_000;

let modifiedAt: Map<DateString, UnixTimeMs>;
let messages: Set<DateString>;
/** Days whose note fails to be read once. */
let unreadableNotes: Set<DateString>;
let today: DateString;
let notifyChanged: ReturnType<typeof vi.fn<(date: DateString) => Promise<void>>>;
let watch: DiaryTrackingItemsMessageWatch | undefined;

function startWatch(): DiaryTrackingItemsMessageWatch {
    watch = watchDiaryTrackingItemsMessages({
        today: () => today,
        hasMessage: (date) => {
            if (unreadableNotes.delete(date)) {
                const error = new Error(`The note of ${date} has broken frontmatter`);

                return Promise.reject(error);
            }

            const isOpen = messages.has(date);

            return Promise.resolve(isOpen);
        },
        readModifiedAt: (date) => {
            const time = modifiedAt.get(date);

            return Promise.resolve(time);
        },
        notifyChanged,
        intervalMs: INTERVAL_MS,
    });

    return watch;
}

beforeEach(() => {
    vi.useFakeTimers();
    modifiedAt = new Map([
        [
            '2026-12-12',
            100,
        ],
        [
            '2026-12-13',
            200,
        ],
    ]);
    messages = new Set();
    unreadableNotes = new Set();
    today = '2026-12-13';
    notifyChanged = vi.fn(() => Promise.resolve());
});

afterEach(() => {
    watch?.stop();
    watch = undefined;
    vi.useRealTimers();
});

describe('watchDiaryTrackingItemsMessages', () => {
    it('reports a tracked daily note once on the first poll, then once per change', async () => {
        const { track } = startWatch();

        track('2026-12-13');
        await vi.advanceTimersByTimeAsync(INTERVAL_MS * 2);
        expect(notifyChanged).toHaveBeenCalledOnce();

        modifiedAt.set('2026-12-13', 201);
        await vi.advanceTimersByTimeAsync(INTERVAL_MS * 2);

        expect(notifyChanged).toHaveBeenCalledTimes(2);
    });

    it('reports a note that changed before it was tracked, e.g. a score set while the message was being sent', async () => {
        const { track } = startWatch();

        modifiedAt.set('2026-12-13', 201);
        track('2026-12-13');
        await vi.advanceTimersByTimeAsync(INTERVAL_MS);

        expect(notifyChanged).toHaveBeenCalledExactlyOnceWith('2026-12-13');
    });

    it('does not report a note that is not tracked', async () => {
        startWatch();

        modifiedAt.set('2026-12-12', 101);
        modifiedAt.set('2026-12-13', 201);
        await vi.advanceTimersByTimeAsync(INTERVAL_MS);

        expect(notifyChanged).not.toHaveBeenCalled();
    });

    it('after a restart, tracks today and yesterday when their notes keep a message id', async () => {
        messages = new Set([
            '2026-12-12',
            '2026-12-11',
        ]);
        modifiedAt.set('2026-12-11', 50);
        startWatch();
        await vi.advanceTimersByTimeAsync(INTERVAL_MS * 2);

        modifiedAt.set('2026-12-11', 51);
        modifiedAt.set('2026-12-12', 101);
        modifiedAt.set('2026-12-13', 201);
        await vi.advanceTimersByTimeAsync(INTERVAL_MS);

        expect(notifyChanged.mock.calls).toEqual([
            ['2026-12-12'],
            ['2026-12-12'],
        ]);
    });

    it('after a restart, reports a note with a message id once even without a new change, until cluster-helper gets it', async () => {
        const error = new Error('cluster-helper is down');

        messages = new Set(['2026-12-13']);
        notifyChanged.mockRejectedValueOnce(error);
        startWatch();
        await vi.advanceTimersByTimeAsync(INTERVAL_MS * 4);

        expect(notifyChanged).toHaveBeenCalledTimes(2);
    });

    it('after a restart, finds the other day when one note cannot be read, and that one on the next poll', async () => {
        messages = new Set([
            '2026-12-12',
            '2026-12-13',
        ]);
        unreadableNotes = new Set(['2026-12-12']);
        startWatch();
        await vi.advanceTimersByTimeAsync(INTERVAL_MS);
        const afterFirstPoll = [...notifyChanged.mock.calls];

        await vi.advanceTimersByTimeAsync(INTERVAL_MS);

        expect(afterFirstPoll).toEqual([['2026-12-13']]);
        expect(notifyChanged.mock.calls).toEqual([
            ['2026-12-13'],
            ['2026-12-12'],
        ]);
    });

    it('stops watching a day once it is older than yesterday', async () => {
        const { track } = startWatch();

        track('2026-12-12');
        today = '2026-12-14';
        modifiedAt.set('2026-12-12', 101);
        await vi.advanceTimersByTimeAsync(INTERVAL_MS);
        today = '2026-12-13';
        await vi.advanceTimersByTimeAsync(INTERVAL_MS);

        expect(notifyChanged).not.toHaveBeenCalled();
    });

    it('reports a change again on the next poll when cluster-helper failed, and then stops', async () => {
        const error = new Error('cluster-helper is down');

        notifyChanged.mockRejectedValueOnce(error);
        const { track } = startWatch();

        track('2026-12-13');
        await vi.advanceTimersByTimeAsync(INTERVAL_MS * 3);

        expect(notifyChanged).toHaveBeenCalledTimes(2);
    });

    it('stops watching a deleted daily note', async () => {
        const { track } = startWatch();

        track('2026-12-13');
        modifiedAt.delete('2026-12-13');
        await vi.advanceTimersByTimeAsync(INTERVAL_MS);
        modifiedAt.set('2026-12-13', 300);
        await vi.advanceTimersByTimeAsync(INTERVAL_MS);

        expect(notifyChanged).not.toHaveBeenCalled();
    });
});
