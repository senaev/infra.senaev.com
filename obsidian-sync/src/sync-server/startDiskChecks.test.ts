import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createTestVaultStore } from '../vault-store/createTestVaultStore.test-util';

import { checkDisk } from './checkDisk';
import { ServerIndex } from './ServerIndex';
import { startDiskChecks } from './startDiskChecks';
import { createSyncMetrics, type SyncMetrics } from './syncMetrics';

vi.mock('./checkDisk', () => {
    return { checkDisk: vi.fn() };
});
vi.mock('../logger', () => {
    return {
        logger: {
            info: vi.fn(),
            warn: vi.fn(),
        },
    };
});

const checkDiskMock = vi.mocked(checkDisk);

describe('startDiskChecks', () => {
    let index: ServerIndex;
    let metrics: SyncMetrics;

    function start() {
        return startDiskChecks({
            index,
            metrics,
            files: createTestVaultStore('/vault').createFileManagerForSource('sync'),
        });
    }

    function getCheckTypes() {
        return checkDiskMock.mock.calls.map(([{ type }]) => type);
    }

    beforeEach(() => {
        vi.useFakeTimers({
            toFake: [
                'setInterval',
                'clearInterval',
            ],
        });
        checkDiskMock.mockReset();
        checkDiskMock.mockResolvedValue([]);
        index = new ServerIndex(':memory:');
        metrics = createSyncMetrics();
    });

    afterEach(() => {
        index.close();
        vi.useRealTimers();
    });

    it('makes one full check, and then a quick one every 5 seconds until it is closed', async () => {
        const checks = start();

        await checks.firstCheck;
        await vi.advanceTimersByTimeAsync(10_000);
        await checks.close();
        await vi.advanceTimersByTimeAsync(10_000);

        const types = getCheckTypes();

        expect(types).toEqual([
            'full',
            'quick',
            'quick',
        ]);
    });

    it('repeats the full check until it succeeds', async () => {
        checkDiskMock.mockRejectedValueOnce(new Error('Broken disk'));

        const checks = start();

        await checks.firstCheck;
        await vi.advanceTimersByTimeAsync(10_000);
        await checks.close();

        const types = getCheckTypes();

        expect(types).toEqual([
            'full',
            'full',
            'quick',
        ]);
    });

    it('counts the checks and the differences by kind', async () => {
        const folder = { type: 'folder' as const };

        checkDiskMock.mockRejectedValueOnce(new Error('Broken disk'));
        checkDiskMock.mockResolvedValueOnce([
            {
                path: 'private-1',
                expected: folder,
                actual: null,
            },
            {
                path: 'private-2',
                expected: null,
                actual: folder,
            },
            {
                path: 'private-3',
                expected: null,
                actual: folder,
            },
        ]);

        const checks = start();

        await checks.firstCheck;
        await vi.advanceTimersByTimeAsync(10_000);
        await checks.close();

        const text = await metrics.render();
        const lines = text.split('\n');
        const expectedLines = expect.arrayContaining([
            'obsidian_sync_disk_checks_total{type="full",result="failed"} 1',
            'obsidian_sync_disk_checks_total{type="full",result="done"} 1',
            'obsidian_sync_disk_checks_total{type="quick",result="done"} 1',
            'obsidian_sync_disk_differences_total{check="full",kind="missing"} 1',
            'obsidian_sync_disk_differences_total{check="full",kind="new"} 2',
        ]);

        expect(lines).toEqual(expectedLines);
        expect(text).not.toContain('private');
    });

    it('does not start a check while another one runs, and aborts and awaits it when it closes', async () => {
        checkDiskMock.mockImplementation(({ execution: { signal } }) => new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(new Error('Aborted')), { once: true });
        }));

        const checks = start();

        await vi.advanceTimersByTimeAsync(10_000);
        await checks.close();
        await checks.firstCheck;

        const types = getCheckTypes();

        expect(types).toEqual(['full']);
    });
});
