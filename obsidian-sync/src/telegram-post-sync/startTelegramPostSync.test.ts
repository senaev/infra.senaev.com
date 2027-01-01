import { setImmediate } from 'node:timers/promises';

import {
    beforeEach, describe, expect, it, vi,
} from 'vitest';

const mocks = vi.hoisted(() => {
    return {
        load: vi.fn(),
        find: vi.fn(),
        sync: vi.fn(),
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
vi.mock('./findTrackedNotes', () => {
    return { findTrackedNotes: mocks.find };
});
vi.mock('./syncNoteToTelegramPost', () => {
    return { syncNoteToTelegramPost: mocks.sync };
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

/** Starts the sync, and returns the function that reports a changed file to it. */
async function start() {
    const background = startTelegramPostSyncInBackground(store);

    await setImmediate();
    const report = mocks.onChange.mock.calls[0]?.[0] as (change: VaultChange) => void;

    return {
        background,
        change: (path: string) => report({
            path,
            operation: 'replace',
            source: 'mcp',
        }),
    };
}

beforeEach(() => {
    vi.resetAllMocks();
    mocks.onChange.mockReturnValue(mocks.stopListening);
    mocks.find.mockResolvedValue([]);
    mocks.sync.mockResolvedValue(undefined);
});

describe('startTelegramPostSyncInBackground', () => {
    it('pushes the tracked notes at the start', async () => {
        mocks.find.mockResolvedValue([
            'A.md',
            'B.md',
        ]);

        const { background } = await start();

        await background.close();
        expect(mocks.sync.mock.calls).toEqual([
            [
                files,
                'A.md',
            ],
            [
                files,
                'B.md',
            ],
        ]);
    });

    it('pushes the changed notes, but not other files, until it is closed', async () => {
        const { background, change } = await start();

        change('folder/A.md');
        change('.trash/B.md');
        change('data.json');

        expect(mocks.sync).toHaveBeenCalledExactlyOnceWith(files, 'folder/A.md');
        expect(mocks.stopListening).not.toHaveBeenCalled();

        await background.close();
        expect(mocks.stopListening).toHaveBeenCalledTimes(1);
    });

    it('waits for the running pushes when it is closed', async () => {
        const gate = Promise.withResolvers<void>();
        const { background, change } = await start();

        mocks.sync.mockReturnValue(gate.promise);
        change('A.md');
        let closed = false;
        const closing = background.close().then(() => {
            closed = true;
        });

        await setImmediate();
        expect(closed).toBe(false);

        gate.resolve();
        await closing;
        expect(closed).toBe(true);
    });

    it('closing during the search for tracked notes prevents later pushes', async () => {
        const search = Promise.withResolvers<string[]>();

        mocks.find.mockReturnValue(search.promise);
        const { background } = await start();
        const closing = background.close();

        search.resolve(['A.md']);
        await closing;
        expect(mocks.sync).not.toHaveBeenCalled();
        expect(mocks.stopListening).toHaveBeenCalledTimes(1);
    });

    it('does not start to listen when it is closed before the saved hashes are loaded', async () => {
        const loading = Promise.withResolvers<void>();

        mocks.load.mockReturnValue(loading.promise);
        const { background } = await start();
        const closing = background.close();

        loading.resolve();
        await closing;
        expect(mocks.onChange).not.toHaveBeenCalled();
    });
});
