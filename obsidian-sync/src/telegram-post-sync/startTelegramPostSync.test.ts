import {
    beforeEach, afterEach, describe, expect, it, vi,
} from 'vitest';

const mocks = vi.hoisted(() => {
    return {
        load: vi.fn(),
        scan: vi.fn(),
        reconcile: vi.fn(),
        sync: vi.fn(),
        watch: vi.fn(),
        closeWatch: vi.fn(),
        onChange: vi.fn(),
        stopListening: vi.fn(),
        report: vi.fn(),
    };
});

vi.mock('../logger', () => {
    return { logger: { info: vi.fn() } };
});
vi.mock('./pushedNoteHashes', () => {
    return { loadPushedNoteHashes: mocks.load };
});
vi.mock('./scanVaultForTrackedNotes', () => {
    return { scanVaultForTrackedNotes: mocks.scan };
});
vi.mock('./reconcileTrackedNotes', () => {
    return { reconcileTrackedNotes: mocks.reconcile };
});
vi.mock('./syncNoteToTelegramPost', () => {
    return { syncNoteToTelegramPost: mocks.sync };
});
vi.mock('./watchVaultForNoteChanges', () => {
    return { watchVaultForNoteChanges: mocks.watch };
});
vi.mock('./reportSyncError', () => {
    return { reportSyncError: mocks.report };
});

import { createTestVaultStore } from '../vault-store/createTestVaultStore.test-util';
import type { VaultChange } from '../vault-store/VaultFileManager';

import { startTelegramPostSyncInBackground } from './startTelegramPostSync';

const files = createTestVaultStore('/unused-vault').createFileManagerForSource('telegram');
const store = {
    createFileManagerForSource: () => files,
    onChange: mocks.onChange,
};

beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    mocks.onChange.mockReturnValue(mocks.stopListening);
    mocks.scan.mockResolvedValue([]);
    mocks.sync.mockResolvedValue(undefined);
    mocks.reconcile.mockResolvedValue(undefined);
    mocks.watch.mockReturnValue(mocks.closeWatch);
});
afterEach(() => {
    vi.useRealTimers();
});

describe('background sync cleanup', () => {
    it('stops the watcher and timer immediately and waits for in-flight work', async () => {
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const background = startTelegramPostSyncInBackground(store);

        await vi.advanceTimersByTimeAsync(0);
        const changed = mocks.watch.mock.calls[0]?.[0] as (path: string) => void;

        mocks.sync.mockReturnValue(gate);
        changed('A.md');
        let drained = false;
        const closing = background.close().then(() => {
            drained = true;
        });

        expect(mocks.closeWatch).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(30000);
        expect(drained).toBe(false);
        expect(mocks.reconcile).not.toHaveBeenCalled();
        changed('B.md');
        expect(mocks.sync).toHaveBeenCalledTimes(1);
        release();
        await closing;
        expect(drained).toBe(true);
        const timerCount = vi.getTimerCount();

        expect(timerCount).toBe(0);
    });

    it('closing during initial scanning prevents later pushes and scheduling', async () => {
        let release: (notes: { relativePath: string }[]) => void = () => undefined;

        mocks.scan.mockReturnValue(new Promise((resolve) => {
            release = resolve;
        }));
        const background = startTelegramPostSyncInBackground(store);
        const closing = background.close();

        release([{ relativePath: 'A.md' }]);
        await closing;
        expect(mocks.sync).not.toHaveBeenCalled();
        expect(mocks.closeWatch).toHaveBeenCalledTimes(1);
        const timerCount = vi.getTimerCount();

        expect(timerCount).toBe(0);
    });
});

describe('changes made through the store', () => {
    it('pushes the changed notes, but not other files, until it is closed', async () => {
        const background = startTelegramPostSyncInBackground(store);

        await vi.advanceTimersByTimeAsync(0);
        const report = mocks.onChange.mock.calls[0]?.[0] as (change: VaultChange) => void;

        for (const path of [
            'folder/A.md',
            '.trash/B.md',
            'data.json',
        ]) {
            report({
                path,
                operation: 'replace',
                source: 'mcp',
            });
        }

        expect(mocks.sync).toHaveBeenCalledExactlyOnceWith(files, 'folder/A.md');
        expect(mocks.stopListening).not.toHaveBeenCalled();

        await background.close();
        expect(mocks.stopListening).toHaveBeenCalledTimes(1);
    });
});
