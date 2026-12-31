import { setImmediate } from 'node:timers/promises';

import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import type { Milliseconds } from '../types/Time/Milliseconds';

import {
    startSyncLoop, type SyncLoop, type SyncStatus,
} from './startSyncLoop';
import { syncVault } from './syncVault';
import { createMemorySyncClient, type MemorySyncClient } from './test-utils/createMemorySyncClient.test-util';
import { createMemorySyncServer } from './test-utils/createMemorySyncServer.test-util';
import { editFiles } from './test-utils/writeFiles.test-util';
import type { SyncApi } from './SyncApi';

describe('startSyncLoop', () => {
    let mac: MemorySyncClient;
    let phone: MemorySyncClient;
    let server: SyncApi;
    let loop: SyncLoop;
    let lastStatus: SyncStatus | null;

    /** Lets the time pass, and then the started sync finish. */
    async function pass(ms: Milliseconds): Promise<void> {
        await vi.advanceTimersByTimeAsync(ms);

        do {
            await setImmediate();
        } while (lastStatus?.type === 'syncing');
    }

    async function startPhone(): Promise<void> {
        loop = startSyncLoop({
            device: phone.device,
            server,
            onStatus: (status) => {
                lastStatus = status;
            },
        });
        await pass(0);
    }

    beforeEach(() => {
        vi.useFakeTimers({
            toFake: [
                'setTimeout',
                'clearTimeout',
            ],
        });
        mac = createMemorySyncClient();
        phone = createMemorySyncClient();
        ({ server } = createMemorySyncServer());
        lastStatus = null;
    });

    afterEach(async () => {
        await loop.stop();

        const timers = vi.getTimerCount();

        vi.useRealTimers();
        expect(timers).toBe(0);
    });

    it('gets a change of the server at once', async () => {
        await startPhone();
        editFiles(mac, { 'note.md': 'text' });
        await syncVault(mac.device, server);
        await pass(0);

        const contents = phone.getContents();

        expect(contents).toEqual({ 'note.md': 'text' });
        expect(lastStatus).toEqual({
            type: 'synced',
            syncedAt: 0,
        });
    });

    it('sends a change of the device at once', async () => {
        await startPhone();
        editFiles(phone, { 'note.md': 'text' });
        loop.syncNow();
        await pass(0);
        await syncVault(mac.device, server);

        const contents = mac.getContents();

        expect(contents).toEqual({ 'note.md': 'text' });
    });

    it('does nothing while both sides are the same', async () => {
        const getChanges = vi.spyOn(server, 'getChanges');

        await startPhone();
        await pass(60_000);

        expect(getChanges).toHaveBeenCalledTimes(1);
    });

    it('syncs once more after changes during a sync', async () => {
        const save = server.write;
        const getChanges = vi.spyOn(server, 'getChanges');

        editFiles(phone, { 'first.md': 'first' });
        vi.spyOn(server, 'write').mockImplementationOnce((request) => {
            editFiles(phone, { 'second.md': 'second' });
            loop.syncNow();
            loop.syncNow();

            return save(request);
        });
        await startPhone();

        // The last one handles the own uploads of the phone.
        expect(getChanges).toHaveBeenCalledTimes(3);
        await syncVault(mac.device, server);

        const contents = mac.getContents();

        expect(contents).toEqual({
            'first.md': 'first',
            'second.md': 'second',
        });
    });

    it('tries an unfinished path again after 10 seconds', async () => {
        const error = new Error('The disk is full');
        const write = vi.spyOn(server, 'write').mockRejectedValueOnce(error);

        editFiles(phone, { 'note.md': 'text' });
        await startPhone();

        expect(lastStatus).toEqual({
            type: 'unfinished',
            paths: ['note.md'],
        });

        await pass(9999);
        expect(write).toHaveBeenCalledTimes(1);

        await pass(1);
        expect(write).toHaveBeenCalledTimes(2);
        expect(lastStatus?.type).toBe('synced');
    });

    it('tries again every 10 seconds without a connection, and logs it once', async () => {
        const error = new Error('No connection');
        const getChanges = vi.spyOn(server, 'getChanges')
            .mockRejectedValueOnce(error)
            .mockRejectedValueOnce(error);

        await startPhone();
        await pass(9999);

        expect(getChanges).toHaveBeenCalledTimes(1);
        expect(lastStatus).toEqual({
            type: 'interrupted',
            message: 'No connection',
        });

        await pass(1);
        await pass(10_000);

        const actions = phone.takeActions();

        expect(actions).toEqual([
            'interrupted',
            'resumed',
            'synced',
        ]);
        expect(lastStatus?.type).toBe('synced');
    });

    it('logs that everything is synced, and not again until something happens', async () => {
        await startPhone();
        loop.syncNow();
        await pass(0);

        const actionsWithoutChanges = phone.takeActions();

        expect(actionsWithoutChanges).toEqual(['synced']);

        editFiles(phone, { 'note.md': 'text' });
        loop.syncNow();
        await pass(0);

        const actions = phone.takeActions();

        expect(actions).toEqual([
            'uploaded note.md',
            'synced',
        ]);
    });

    it('does not log that everything is synced while a path is unfinished', async () => {
        const error = new Error('The disk is full');

        vi.spyOn(server, 'write').mockRejectedValueOnce(error);
        editFiles(phone, { 'note.md': 'text' });
        await startPhone();

        const actions = phone.takeActions();

        expect(actions).not.toContain('synced');
    });

    it('waits before the next try when the connection is lost during the waiting', async () => {
        const error = new Error('No connection');
        const getChanges = vi.spyOn(server, 'getChanges');

        vi.spyOn(server, 'waitForNextChange').mockRejectedValueOnce(error);
        await startPhone();
        await pass(9999);

        expect(getChanges).toHaveBeenCalledTimes(1);
        expect(lastStatus?.type).toBe('interrupted');

        await pass(1);

        expect(lastStatus?.type).toBe('synced');
    });

    it('does nothing after the stop', async () => {
        await startPhone();
        await loop.stop();
        editFiles(phone, { 'note.md': 'text' });
        loop.syncNow();
        await pass(60_000);

        const { changes } = await server.getChanges(null);

        expect(changes).toEqual([]);
    });
});
