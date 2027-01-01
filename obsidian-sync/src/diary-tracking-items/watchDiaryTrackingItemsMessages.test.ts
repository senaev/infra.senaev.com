import { writeFile } from 'node:fs/promises';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import { dailyNotePath } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import { fromEntries } from 'senaev-utils/src/utils/Object/fromEntries/fromEntries';
import { getObjectEntries } from 'senaev-utils/src/utils/Object/getObjectEntries/getObjectEntries';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';
import { dailyNoteWith } from '../vault-tools/diaryTracking/diaryTracking.test-util';

import {
    DIARY_TRACKING_ITEMS_POLL_INTERVAL_MS, type DiaryTrackingItemsMessageWatch, watchDiaryTrackingItemsMessages,
} from './watchDiaryTrackingItemsMessages';

const INTERVAL_MS = DIARY_TRACKING_ITEMS_POLL_INTERVAL_MS;
/** Midday in Madrid, so today there is the same day as in UTC. */
const MIDDAY = 'T12:00:00Z';
const TODAY = '2026-12-13';
const YESTERDAY = '2026-12-12';
const BEFORE_YESTERDAY = '2026-12-11';

const NOTE_WITHOUT_MESSAGE = dailyNoteWith('diary_score-mood:\n');
const NOTE_WITH_MESSAGE = dailyNoteWith('diary_score-mood:\ntelegram_diary_tracking_items_message: 77\n');
const NOTE_WITH_BROKEN_FRONTMATTER = dailyNoteWith('diary_score-mood: [\ntelegram_diary_tracking_items_message: 77\n');

let vault: TestVault | undefined;
let watch: DiaryTrackingItemsMessageWatch | undefined;
let clusterHelper: { fetch: ReturnType<typeof vi.fn<MtlsClient['fetch']>> };

function okResponse(): Response {
    const body = JSON.stringify({ status: 'ok' });

    return new Response(body, { status: 200 });
}

/** A vault with the daily notes of yesterday and today, without a message, unless `notes` gives another one. */
async function startWatch(notes: Partial<Record<DateString, string>>): Promise<DiaryTrackingItemsMessageWatch> {
    const days = {
        [YESTERDAY]: NOTE_WITHOUT_MESSAGE,
        [TODAY]: NOTE_WITHOUT_MESSAGE,
        ...notes,
    };
    const dayEntries = getObjectEntries(days);
    const entries = dayEntries.flatMap(([
        date,
        content,
    ]): [string, string][] => {
        if (content === undefined) {
            return [];
        }

        return [
            [
                dailyNotePath(date),
                content,
            ],
        ];
    });
    const files = fromEntries(entries);

    vault = await createTestVault(files);
    watch = watchDiaryTrackingItemsMessages({
        config: vault.config,
        clusterHelper,
    });

    return watch;
}

function notePath(date: DateString): string {
    const path = dailyNotePath(date);

    return vault?.path(path) ?? '';
}

/** Writes the daily note of `date` again, so its modification time changes. */
async function write(date: DateString, content: string): Promise<void> {
    const absolutePath = notePath(date);
    const relativePath = dailyNotePath(date);

    await writeFile(absolutePath, content, 'utf8');
    vault?.config.files.forgetContents([relativePath]);
    await vault?.saveDiskToIndex();
}

function change(date: DateString): Promise<void> {
    const now = Date.now();

    return write(date, `${NOTE_WITH_MESSAGE}changed at ${now}\n`);
}

/** The dates that cluster-helper was told about, in order. */
function notified(): DateString[] {
    return clusterHelper.fetch.mock.calls.map(([
        path,
        init,
    ]) => {
        expect(path).toBe('/diary-tracking-items/changed');

        const text = String(init?.body);
        const body = JSON.parse(text) as { date: DateString };

        return body.date;
    });
}

/** Turns of the event loop that one poll of the in-memory vault needs at most, with room to spare. */
const TURNS_PER_POLL = 50;

/**
 * Runs `count` polls, each to its end. Only the interval and the clock are fake: the vault reads
 * yield with `setImmediate`, so each poll finishes on real turns of the event loop.
 */
async function polls(count: number): Promise<void> {
    for (let poll = 0; poll < count; poll++) {
        vi.advanceTimersByTime(INTERVAL_MS);

        for (let turn = 0; turn < TURNS_PER_POLL; turn++) {
            await new Promise<void>((resolve) => {
                setImmediate(resolve);
            });
        }
    }
}

beforeEach(() => {
    const now = new Date(`${TODAY}${MIDDAY}`);

    vi.useFakeTimers({
        now,
        toFake: [
            'setInterval',
            'clearInterval',
            'Date',
            // For the age of the files in the memory of the vault store.
            'performance',
            'setTimeout',
            'clearTimeout',
        ],
    });
    clusterHelper = {
        fetch: vi.fn<MtlsClient['fetch']>(() => {
            const response = okResponse();

            return Promise.resolve(response);
        }),
    };
});

afterEach(async () => {
    watch?.stop();
    watch = undefined;
    vi.useRealTimers();
    await vault?.remove();
    vault = undefined;
});

describe('watchDiaryTrackingItemsMessages', () => {
    it('reports a tracked daily note once on the first poll, then once per change', async () => {
        const { track } = await startWatch({});

        track(TODAY);
        await polls(2);
        const afterTracking = notified();

        await change(TODAY);
        await polls(2);

        expect(afterTracking).toEqual([TODAY]);
        const dates = notified();

        expect(dates).toEqual([
            TODAY,
            TODAY,
        ]);
    });

    it('reports a note that changed before it was tracked, e.g. a score set while the message was being sent', async () => {
        const { track } = await startWatch({});

        await change(TODAY);
        track(TODAY);
        await polls(1);

        const dates = notified();

        expect(dates).toEqual([TODAY]);
    });

    it('does not report a note that is not tracked', async () => {
        await startWatch({});

        await polls(1);
        await change(YESTERDAY);
        await change(TODAY);
        await polls(1);

        const dates = notified();

        expect(dates).toEqual([]);
    });

    it('after a restart, tracks today and yesterday when their notes keep a message id', async () => {
        await startWatch({
            [BEFORE_YESTERDAY]: NOTE_WITH_MESSAGE,
            [YESTERDAY]: NOTE_WITH_MESSAGE,
        });
        await polls(2);

        await change(BEFORE_YESTERDAY);
        await change(YESTERDAY);
        await change(TODAY);
        await polls(1);

        const dates = notified();

        expect(dates).toEqual([
            YESTERDAY,
            YESTERDAY,
        ]);
    });

    it('after a restart, reports a note with a message id once even without a new change, until cluster-helper gets it', async () => {
        const down = new Response('cluster-helper is down', { status: 502 });

        clusterHelper.fetch.mockResolvedValueOnce(down);
        await startWatch({ [TODAY]: NOTE_WITH_MESSAGE });
        await polls(4);

        const dates = notified();

        expect(dates).toEqual([
            TODAY,
            TODAY,
        ]);
    });

    it('after a restart, finds the other day when one note cannot be read, and that one once it is fixed', async () => {
        await startWatch({
            [YESTERDAY]: NOTE_WITH_BROKEN_FRONTMATTER,
            [TODAY]: NOTE_WITH_MESSAGE,
        });
        await polls(1);
        const afterFirstPoll = notified();

        await write(YESTERDAY, NOTE_WITH_MESSAGE);
        await polls(1);

        expect(afterFirstPoll).toEqual([TODAY]);
        const dates = notified();

        expect(dates).toEqual([
            TODAY,
            YESTERDAY,
        ]);
    });

    it('stops watching a day once it is older than yesterday', async () => {
        const { track } = await startWatch({});
        const tomorrow = new Date(`2026-12-14${MIDDAY}`);
        const today = new Date(`${TODAY}${MIDDAY}`);

        track(YESTERDAY);
        vi.setSystemTime(tomorrow);
        await change(YESTERDAY);
        await polls(1);
        vi.setSystemTime(today);
        await polls(1);

        const dates = notified();

        expect(dates).toEqual([]);
    });

    it('reports a change again on the next poll when cluster-helper failed, and then stops', async () => {
        const down = new Response('cluster-helper is down', { status: 502 });

        clusterHelper.fetch.mockResolvedValueOnce(down);
        const { track } = await startWatch({});

        track(TODAY);
        await polls(3);

        const dates = notified();

        expect(dates).toEqual([
            TODAY,
            TODAY,
        ]);
    });

    it('stops watching a deleted daily note', async () => {
        const { track } = await startWatch({});

        track(TODAY);
        await vault?.config.files.write({
            writes: [
                {
                    operation: 'remove',
                    path: dailyNotePath(TODAY),
                    expectedHash: hashContent(NOTE_WITHOUT_MESSAGE),
                },
            ],
            execution: createCommandExecution(),
        });
        await polls(1);
        await change(TODAY);
        await polls(1);

        const dates = notified();

        expect(dates).toEqual([]);
    });
});
