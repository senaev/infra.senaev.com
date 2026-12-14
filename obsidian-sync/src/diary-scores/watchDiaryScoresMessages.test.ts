import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { type DiaryScoresMessageWatch, watchDiaryScoresMessages } from './watchDiaryScoresMessages';

const INTERVAL_MS = 5_000;

let modifiedAt: Map<string, number>;
let openMessages: Set<string>;
let today: string;
let notifyChanged: ReturnType<typeof vi.fn<(date: string) => Promise<void>>>;
let watch: DiaryScoresMessageWatch | undefined;

function startWatch(): DiaryScoresMessageWatch {
    watch = watchDiaryScoresMessages({
        today: () => today,
        hasOpenMessage: (date) => {
            const isOpen = openMessages.has(date);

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
    openMessages = new Set();
    today = '2026-12-13';
    notifyChanged = vi.fn(() => Promise.resolve());
});

afterEach(() => {
    watch?.stop();
    watch = undefined;
    vi.useRealTimers();
});

describe('watchDiaryScoresMessages', () => {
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

    it('does not report a note that is not tracked or no longer tracked', async () => {
        const { track, untrack } = startWatch();

        track('2026-12-13');
        untrack('2026-12-13');
        modifiedAt.set('2026-12-12', 101);
        modifiedAt.set('2026-12-13', 201);
        await vi.advanceTimersByTimeAsync(INTERVAL_MS);

        expect(notifyChanged).not.toHaveBeenCalled();
    });

    it('after a restart, tracks today and yesterday when their notes keep an open message', async () => {
        openMessages = new Set([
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

    it('after a restart, reports a note with an open message once even without a new change, until cluster-helper gets it', async () => {
        const error = new Error('cluster-helper is down');

        openMessages = new Set(['2026-12-13']);
        notifyChanged.mockRejectedValueOnce(error);
        startWatch();
        await vi.advanceTimersByTimeAsync(INTERVAL_MS * 4);

        expect(notifyChanged).toHaveBeenCalledTimes(2);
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

    it('does not start watching again a note that was untracked while its change was being reported', async () => {
        const { track, untrack } = startWatch();

        notifyChanged.mockImplementationOnce((date) => {
            untrack(date);

            return Promise.resolve();
        });
        track('2026-12-13');
        await vi.advanceTimersByTimeAsync(INTERVAL_MS);
        modifiedAt.set('2026-12-13', 202);
        await vi.advanceTimersByTimeAsync(INTERVAL_MS);

        expect(notifyChanged).toHaveBeenCalledOnce();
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
