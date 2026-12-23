import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { logger } from '../logger';

import {
    CHANNEL_RENEWAL_INTERVAL_MS,
    CHANNEL_RETRY_INTERVAL_MS,
    createFamilyCalendarWatcher,
    type FamilyCalendarWatcher,
} from './familyCalendarWatcher';
import type { CalendarChanges, GoogleCalendarApi } from './googleCalendarApi';

vi.mock('../logger', () => {
    return {
        logger: {
            info: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
        },
    };
});

const EVENT_CHANGED = '📅 Family calendar event changed';

const listChanges = vi.fn<GoogleCalendarApi['listChanges']>();
const openChannel = vi.fn<GoogleCalendarApi['openChannel']>();
const closeChannel = vi.fn<GoogleCalendarApi['closeChannel']>();

let watcher: FamilyCalendarWatcher;

function loggedChanges(): unknown[] {
    return vi.mocked(logger.info).mock.calls
        .filter((call: unknown[]) => call[1] === EVENT_CHANGED)
        .map(([fields]) => fields);
}

function flush(): Promise<unknown> {
    return vi.advanceTimersByTimeAsync(0);
}

async function startWithSyncToken(syncToken: string): Promise<void> {
    listChanges.mockResolvedValueOnce({
        syncToken,
        events: [{ id: 'old' }],
    });
    watcher.start();
    await flush();
}

async function notify(): Promise<void> {
    watcher.notifyChanged();
    await flush();
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(logger.info).mockReset();
    vi.mocked(logger.error).mockReset();
    listChanges.mockReset().mockResolvedValue({
        syncToken: 'next',
        events: [],
    });
    openChannel.mockReset().mockImplementation(({ id }) => Promise.resolve({
        id,
        resourceId: 'resource',
    }));
    closeChannel.mockReset().mockResolvedValue();
    watcher = createFamilyCalendarWatcher({
        api: {
            listChanges,
            openChannel,
            closeChannel,
        },
        webhookUrl: 'https://api.test/family-calendar-webhook',
        webhookToken: 'token',
    });
});

afterEach(async () => {
    await watcher.stop();
    vi.useRealTimers();
});

describe('createFamilyCalendarWatcher', () => {
    it('does not log the events that exist at the start, then logs each change after a notification', async () => {
        await startWithSyncToken('first');

        const changesAtStart = loggedChanges();

        expect(changesAtStart).toEqual([]);

        listChanges.mockResolvedValueOnce({
            syncToken: 'second',
            events: [
                {
                    id: 'a',
                    status: 'confirmed',
                    created: '2026-12-23T10:00:00Z',
                    updated: '2026-12-23T10:00:00Z',
                },
                {
                    id: 'b',
                    status: 'cancelled',
                },
            ],
        });
        await notify();

        expect(listChanges).toHaveBeenLastCalledWith('first');

        const changes = loggedChanges();

        expect(changes).toEqual([
            {
                eventId: 'a',
                change: 'created or updated',
                created: '2026-12-23T10:00:00Z',
                updated: '2026-12-23T10:00:00Z',
            },
            {
                eventId: 'b',
                change: 'deleted',
                created: undefined,
                updated: undefined,
            },
        ]);

        await notify();

        expect(listChanges).toHaveBeenLastCalledWith('second');
    });

    it('reads once more after notifications that arrive during a read', async () => {
        await startWithSyncToken('first');
        listChanges.mockClear();

        const read = Promise.withResolvers<CalendarChanges>();

        listChanges.mockReturnValueOnce(read.promise);
        await notify();
        await notify();
        await notify();

        expect(listChanges).toHaveBeenCalledTimes(1);

        read.resolve({
            syncToken: 'second',
            events: [],
        });
        await flush();

        expect(listChanges).toHaveBeenCalledTimes(2);
        expect(listChanges).toHaveBeenLastCalledWith('second');
    });

    it('starts from a new sync token when the old one expired', async () => {
        await startWithSyncToken('first');

        const expired = Object.assign(new Error('Gone'), { status: 410 });

        listChanges
            .mockRejectedValueOnce(expired)
            .mockResolvedValueOnce({
                syncToken: 'fresh',
                events: [{ id: 'old' }],
            });
        await notify();

        expect(listChanges).toHaveBeenLastCalledWith(null);

        const changes = loggedChanges();

        expect(changes).toEqual([]);

        await notify();

        expect(listChanges).toHaveBeenLastCalledWith('fresh');
    });

    it('keeps the sync token after another error, so no change is lost', async () => {
        await startWithSyncToken('first');

        listChanges.mockRejectedValueOnce(new Error('Google is down'));
        await notify();
        await notify();

        expect(listChanges).toHaveBeenLastCalledWith('first');
    });

    it('replaces the channel before it expires', async () => {
        await startWithSyncToken('first');

        const firstId = openChannel.mock.calls[0]?.[0].id;

        await vi.advanceTimersByTimeAsync(CHANNEL_RENEWAL_INTERVAL_MS);

        expect(openChannel).toHaveBeenCalledTimes(2);
        expect(openChannel.mock.calls[1]?.[0].id).not.toBe(firstId);
        expect(closeChannel).toHaveBeenCalledExactlyOnceWith({
            id: firstId,
            resourceId: 'resource',
        });
    });

    it('tries again soon when the channel cannot be opened, and logs only the message of the error', async () => {
        const error = Object.assign(new Error('Not Found'), { config: { headers: 'secret' } });
        const anyMessage = expect.any(String);

        openChannel.mockRejectedValueOnce(error);
        await startWithSyncToken('first');

        expect(logger.error).toHaveBeenCalledExactlyOnceWith({ error: 'Not Found' }, anyMessage);

        await vi.advanceTimersByTimeAsync(CHANNEL_RETRY_INTERVAL_MS);

        expect(openChannel).toHaveBeenCalledTimes(2);
    });

    it('closes the channel and renews no more after the stop', async () => {
        await startWithSyncToken('first');
        await watcher.stop();

        expect(closeChannel).toHaveBeenCalledOnce();

        await vi.advanceTimersByTimeAsync(CHANNEL_RENEWAL_INTERVAL_MS);

        expect(openChannel).toHaveBeenCalledOnce();
    });
});
