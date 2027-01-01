import { readFile } from 'node:fs/promises';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import { dailyNotePath } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';
import { dailyNoteWith } from '../vault-tools/diaryTracking/diaryTracking.test-util';

import { DIARY_TRACKING_ITEMS_RETRY_DELAY_MS, watchDiaryTrackingItemsMessages } from './watchDiaryTrackingItemsMessages';

/** Midday in Madrid, so today there is the same day as in UTC. */
const MIDDAY = 'T12:00:00Z';
const TODAY = '2026-12-13';
const YESTERDAY = '2026-12-12';
const BEFORE_YESTERDAY = '2026-12-11';

const NOTE_WITHOUT_MESSAGE = dailyNoteWith('diary_score-senaev-mood:\n');
const NOTE_WITH_MESSAGE = dailyNoteWith('diary_score-senaev-mood:\ntelegram_diary_tracking_items_message-senaev: 77\n');
const CHANGED_NOTE = dailyNoteWith('diary_score-senaev-mood: 8\ntelegram_diary_tracking_items_message-senaev: 77\n');
const NOTE_WITH_BROKEN_FRONTMATTER = dailyNoteWith('diary_score-senaev-mood: [\ntelegram_diary_tracking_items_message-senaev: 77\n');

let vault: TestVault | undefined;
let watch: { stop: () => void } | undefined;
let clusterHelper: { fetch: ReturnType<typeof vi.fn<MtlsClient['fetch']>> };

function okResponse(): Response {
    const body = JSON.stringify({ status: 'ok' });

    return new Response(body, { status: 200 });
}

function downResponse(): Response {
    return new Response('cluster-helper is down', { status: 502 });
}

/** Turns of the event loop that the work on the in-memory vault needs at most, with room to spare. */
const TURNS = 50;

/** The vault reads yield with `setImmediate`, which is not fake here, so they finish on real turns of the event loop. */
async function settle(): Promise<void> {
    for (let turn = 0; turn < TURNS; turn++) {
        await new Promise<void>((resolve) => {
            setImmediate(resolve);
        });
    }
}

async function passRetryDelay(): Promise<void> {
    vi.advanceTimersByTime(DIARY_TRACKING_ITEMS_RETRY_DELAY_MS);
    await settle();
}

/** Starts the watch of a vault with these daily notes and waits for the reports of the start. */
async function startWatch({ today, yesterday }: { today: string; yesterday: string }): Promise<TestVault> {
    vault = await createTestVault({
        [dailyNotePath(BEFORE_YESTERDAY)]: NOTE_WITH_MESSAGE,
        [dailyNotePath(YESTERDAY)]: yesterday,
        [dailyNotePath(TODAY)]: today,
    });
    watch = watchDiaryTrackingItemsMessages({
        store: vault.store,
        clusterHelper,
    });
    await settle();

    return vault;
}

async function change({
    testVault, date, content,
}: {
    testVault: TestVault;
    date: DateString;
    content: string;
}): Promise<void> {
    const path = dailyNotePath(date);
    const absolutePath = testVault.path(path);
    const before = await readFile(absolutePath, 'utf8');

    await testVault.config.files.write({
        writes: [
            {
                operation: 'replace',
                path,
                content: Buffer.from(content),
                expectedHash: hashContent(before),
            },
        ],
        execution: createCommandExecution(),
    });
    await settle();
}

/** The reports that cluster-helper got, in order. */
function reports(): { date: DateString; person: string }[] {
    return clusterHelper.fetch.mock.calls.map(([
        path,
        init,
    ]) => {
        expect(path).toBe('/diary-tracking-items/changed');

        const text = String(init?.body);

        return JSON.parse(text) as { date: DateString; person: string };
    });
}

/** The dates that cluster-helper was told about, in order. */
function notified(): DateString[] {
    return reports().map(({ date }) => date);
}

beforeEach(() => {
    const now = new Date(`${TODAY}${MIDDAY}`);

    vi.useFakeTimers({
        now,
        toFake: [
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
    it('reports the notes of yesterday and today with a message once at the start', async () => {
        await startWatch({
            yesterday: NOTE_WITH_MESSAGE,
            today: NOTE_WITH_MESSAGE,
        });
        await passRetryDelay();

        const dates = notified();

        expect(dates).toEqual([
            YESTERDAY,
            TODAY,
        ]);
    });

    it('reports a note once for each person with a message', async () => {
        await startWatch({
            yesterday: NOTE_WITHOUT_MESSAGE,
            today: dailyNoteWith('diary_score-senaev-mood:\ndiary_score-wife-mood:\ntelegram_diary_tracking_items_message-senaev: 77\ntelegram_diary_tracking_items_message-wife: 78\n'),
        });

        const sent = reports();

        expect(sent).toEqual([
            {
                date: TODAY,
                person: 'senaev',
            },
            {
                date: TODAY,
                person: 'wife',
            },
        ]);
    });

    it('reports the other people of a note when the report of one fails, and that one again later', async () => {
        clusterHelper.fetch.mockImplementation((_path, init) => {
            const text = String(init?.body);
            const { person } = JSON.parse(text) as { person: string };
            const response = person === 'wife' ? downResponse() : okResponse();

            return Promise.resolve(response);
        });
        await startWatch({
            yesterday: NOTE_WITHOUT_MESSAGE,
            today: dailyNoteWith('telegram_diary_tracking_items_message-wife: 78\ntelegram_diary_tracking_items_message-senaev: 77\n'),
        });
        const atStart = reports().map(({ person }) => person);

        await passRetryDelay();
        const afterRetry = reports().map(({ person }) => person);

        expect(atStart).toEqual([
            'wife',
            'senaev',
        ]);
        expect(afterRetry).toEqual([
            'wife',
            'senaev',
            'wife',
            'senaev',
        ]);
    });

    it('reports a note when it gets its message, and then each change of it', async () => {
        const testVault = await startWatch({
            yesterday: NOTE_WITHOUT_MESSAGE,
            today: NOTE_WITHOUT_MESSAGE,
        });
        const atStart = notified();

        await change({
            testVault,
            date: TODAY,
            content: NOTE_WITH_MESSAGE,
        });
        const withMessage = notified();

        await change({
            testVault,
            date: TODAY,
            content: CHANGED_NOTE,
        });
        const changed = notified();

        expect(atStart).toEqual([]);
        expect(withMessage).toEqual([TODAY]);
        expect(changed).toEqual([
            TODAY,
            TODAY,
        ]);
    });

    it('does not report a change of a note without a message or of an older day', async () => {
        const testVault = await startWatch({
            yesterday: NOTE_WITHOUT_MESSAGE,
            today: NOTE_WITHOUT_MESSAGE,
        });

        await change({
            testVault,
            date: TODAY,
            content: `${NOTE_WITHOUT_MESSAGE}changed\n`,
        });
        await change({
            testVault,
            date: BEFORE_YESTERDAY,
            content: CHANGED_NOTE,
        });

        const dates = notified();

        expect(dates).toEqual([]);
    });

    it('does not report a deleted note', async () => {
        const { config } = await startWatch({
            yesterday: NOTE_WITHOUT_MESSAGE,
            today: NOTE_WITH_MESSAGE,
        });

        clusterHelper.fetch.mockClear();
        await config.files.write({
            writes: [
                {
                    operation: 'remove',
                    path: dailyNotePath(TODAY),
                    expectedHash: hashContent(NOTE_WITH_MESSAGE),
                },
            ],
            execution: createCommandExecution(),
        });
        await settle();

        const dates = notified();

        expect(dates).toEqual([]);
    });

    it('reports again after a delay when cluster-helper failed, until it gets the report', async () => {
        const first = downResponse();
        const second = downResponse();

        clusterHelper.fetch.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
        await startWatch({
            yesterday: NOTE_WITHOUT_MESSAGE,
            today: NOTE_WITH_MESSAGE,
        });
        const atStart = notified();

        await passRetryDelay();
        await passRetryDelay();
        await passRetryDelay();

        const dates = notified();

        expect(atStart).toEqual([TODAY]);
        expect(dates).toEqual([
            TODAY,
            TODAY,
            TODAY,
        ]);
    });

    it('stops reporting a failed day once it is older than yesterday', async () => {
        const down = downResponse();
        const tomorrow = new Date(`2026-12-14${MIDDAY}`);

        clusterHelper.fetch.mockResolvedValueOnce(down);
        await startWatch({
            yesterday: NOTE_WITH_MESSAGE,
            today: NOTE_WITHOUT_MESSAGE,
        });
        vi.setSystemTime(tomorrow);
        await passRetryDelay();

        const dates = notified();

        expect(dates).toEqual([YESTERDAY]);
    });

    it('reports the other day when one note cannot be read, and that one once it is fixed', async () => {
        const testVault = await startWatch({
            yesterday: NOTE_WITH_BROKEN_FRONTMATTER,
            today: NOTE_WITH_MESSAGE,
        });
        const atStart = notified();

        await change({
            testVault,
            date: YESTERDAY,
            content: NOTE_WITH_MESSAGE,
        });

        const dates = notified();

        expect(atStart).toEqual([TODAY]);
        expect(dates).toEqual([
            TODAY,
            YESTERDAY,
        ]);
    });

    it('reports several changes during a report once after it', async () => {
        const report = Promise.withResolvers<Response>();

        clusterHelper.fetch.mockReturnValueOnce(report.promise);
        const testVault = await startWatch({
            yesterday: NOTE_WITHOUT_MESSAGE,
            today: NOTE_WITH_MESSAGE,
        });

        await change({
            testVault,
            date: TODAY,
            content: CHANGED_NOTE,
        });
        await change({
            testVault,
            date: TODAY,
            content: NOTE_WITH_MESSAGE,
        });
        const during = notified();
        const response = okResponse();

        report.resolve(response);
        await settle();

        const dates = notified();

        expect(during).toEqual([TODAY]);
        expect(dates).toEqual([
            TODAY,
            TODAY,
        ]);
    });

    it('reports nothing after the stop, not even a report that failed', async () => {
        const report = Promise.withResolvers<Response>();

        clusterHelper.fetch.mockReturnValueOnce(report.promise);
        const testVault = await startWatch({
            yesterday: NOTE_WITHOUT_MESSAGE,
            today: NOTE_WITH_MESSAGE,
        });
        const down = downResponse();

        watch?.stop();
        report.resolve(down);
        await settle();
        await passRetryDelay();
        await change({
            testVault,
            date: TODAY,
            content: CHANGED_NOTE,
        });

        const dates = notified();

        expect(dates).toEqual([TODAY]);
    });
});
