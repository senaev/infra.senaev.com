import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createTestVaultStore } from '../vault-store/createTestVaultStore.test-util';
import { ServerIndex } from '../vault-store/ServerIndex';

import { checkDisk } from './checkDisk';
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
const HOUR = 3_600_000;

describe('startDiskChecks', () => {
    let index: ServerIndex;
    let metrics: SyncMetrics;
    let findDifference: VoidFunction;

    function start() {
        const store = createTestVaultStore('/vault');

        vi.spyOn(store, 'onDiskDifference').mockImplementation((listener) => {
            findDifference = listener;

            return () => {
                findDifference = () => {};
            };
        });

        return startDiskChecks({
            index,
            metrics,
            store,
        });
    }

    beforeEach(() => {
        vi.useFakeTimers({
            toFake: [
                'setTimeout',
                'clearTimeout',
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

    it('checks the disk at once and then every hour, until it is closed', async () => {
        const checks = start();

        await vi.advanceTimersByTimeAsync(HOUR - 1);
        expect(checkDiskMock).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(1);
        expect(checkDiskMock).toHaveBeenCalledTimes(2);

        await checks.close();
        await vi.advanceTimersByTimeAsync(HOUR);
        expect(checkDiskMock).toHaveBeenCalledTimes(2);
    });

    it('H8: checks the disk at once when a feature finds a difference, and then again every hour', async () => {
        const checks = start();

        await vi.advanceTimersByTimeAsync(1000);
        findDifference();
        await vi.advanceTimersByTimeAsync(0);
        expect(checkDiskMock).toHaveBeenCalledTimes(2);

        await vi.advanceTimersByTimeAsync(HOUR - 1);
        expect(checkDiskMock).toHaveBeenCalledTimes(2);

        await vi.advanceTimersByTimeAsync(1);
        expect(checkDiskMock).toHaveBeenCalledTimes(3);
        await checks.close();
    });

    it('tries again 5 seconds after a failure', async () => {
        checkDiskMock.mockRejectedValueOnce(new Error('Broken disk'));

        const checks = start();

        await vi.advanceTimersByTimeAsync(5000);
        expect(checkDiskMock).toHaveBeenCalledTimes(2);

        await vi.advanceTimersByTimeAsync(5000);
        expect(checkDiskMock).toHaveBeenCalledTimes(2);
        await checks.close();
    });

    it('counts the checks and the differences by kind', async () => {
        const folder = { type: 'folder' as const };

        checkDiskMock.mockRejectedValueOnce(new Error('Broken disk'));
        checkDiskMock.mockResolvedValueOnce([
            {
                path: 'private-1',
                kind: 'missing',
                expected: folder,
                actual: null,
            },
            {
                path: 'private-2',
                kind: 'new',
                expected: null,
                actual: folder,
            },
            {
                path: 'private-3',
                kind: 'new',
                expected: null,
                actual: folder,
            },
        ]);

        const checks = start();

        await vi.advanceTimersByTimeAsync(10_000);
        await checks.close();

        const text = await metrics.render();
        const lines = text.split('\n');
        const expectedLines = expect.arrayContaining([
            'obsidian_sync_disk_checks_total{result="failed"} 1',
            'obsidian_sync_disk_checks_total{result="done"} 1',
            'obsidian_sync_disk_differences_total{kind="missing"} 1',
            'obsidian_sync_disk_differences_total{kind="new"} 2',
        ]);

        expect(lines).toEqual(expectedLines);
        expect(text).not.toContain('private');
    });

    it('does not start a check while another one runs, and aborts it when it closes', async () => {
        checkDiskMock.mockImplementation(({ execution: { signal } }) => new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(new Error('Aborted')), { once: true });
        }));

        const checks = start();

        await vi.advanceTimersByTimeAsync(HOUR);
        await checks.close();

        expect(checkDiskMock).toHaveBeenCalledTimes(1);
    });
});
