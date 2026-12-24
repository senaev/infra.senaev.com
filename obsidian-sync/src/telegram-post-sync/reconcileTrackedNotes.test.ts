import { utimes, writeFile } from 'node:fs/promises';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';

import { reconcileTrackedNotes } from './reconcileTrackedNotes';
import { syncNoteToTelegramPost } from './syncNoteToTelegramPost';
import {
    deleteTrackedNote, listTrackedNotes, setTrackedNote,
} from './trackedNotes';

vi.mock('../logger', () => {
    return {
        logger: {
            info: vi.fn(),
            warn: vi.fn(),
        },
    };
});
vi.mock('./syncNoteToTelegramPost', () => {
    return { syncNoteToTelegramPost: vi.fn() };
});

const TRACKED_NOTE = '---\ntelegram-post-clone: https://t.me/c/123/4\n---\nText';
const FIRST_TIME = new Date('2026-12-24T10:00:00Z');
const SECOND_TIME = new Date('2026-12-24T11:00:00Z');

let vault: TestVault;
let untrackedTimes: Map<string, number>;

async function writeNote(name: string, text: string, time: Date): Promise<void> {
    const path = vault.path(name);

    await writeFile(path, text);
    await utimes(path, time, time);
}

function reconcile(): Promise<void> {
    return reconcileTrackedNotes({
        files: vault.config.files,
        untrackedTimes,
        signal: new AbortController().signal,
    });
}

beforeEach(async () => {
    vault = await createTestVault({});
    untrackedTimes = new Map();
    // The real one records the note as tracked.
    vi.mocked(syncNoteToTelegramPost).mockReset().mockImplementation(async (files, relativePath) => {
        const { modifiedAt } = await files.stat({
            path: relativePath,
            execution: createCommandExecution(),
        });

        setTrackedNote({
            relativePath,
            targets: [],
            mtimeMs: modifiedAt.getTime(),
        });
    });
});

afterEach(async () => {
    for (const { relativePath } of listTrackedNotes()) {
        deleteTrackedNote(relativePath);
    }

    await vault.remove();
});

describe('reconcileTrackedNotes', () => {
    it('reads a note again only after it changes', async () => {
        await writeNote('tracked.md', TRACKED_NOTE, FIRST_TIME);
        await writeNote('plain.md', 'Text', FIRST_TIME);
        const readText = vi.spyOn(vault.config.files, 'readText');

        await reconcile();
        expect(syncNoteToTelegramPost).toHaveBeenCalledExactlyOnceWith(vault.config.files, 'tracked.md');
        expect(readText).toHaveBeenCalledTimes(2);

        await reconcile();
        expect(readText).toHaveBeenCalledTimes(2);

        await writeNote('tracked.md', `${TRACKED_NOTE} 2`, SECOND_TIME);
        await reconcile();
        expect(readText).toHaveBeenCalledTimes(3);
        expect(syncNoteToTelegramPost).toHaveBeenCalledTimes(2);
    });

    it('pushes a note that becomes tracked', async () => {
        await writeNote('note.md', 'Text', FIRST_TIME);
        await reconcile();
        expect(syncNoteToTelegramPost).not.toHaveBeenCalled();

        await writeNote('note.md', TRACKED_NOTE, SECOND_TIME);
        await reconcile();
        expect(syncNoteToTelegramPost).toHaveBeenCalledTimes(1);
    });

    it('forgets a note that is no longer tracked, and pushes it when the old version comes back', async () => {
        await writeNote('note.md', TRACKED_NOTE, FIRST_TIME);
        await reconcile();
        await writeNote('note.md', 'Text', SECOND_TIME);
        await reconcile();
        const trackedNotes = listTrackedNotes();

        expect(trackedNotes).toEqual([]);

        await writeNote('note.md', TRACKED_NOTE, FIRST_TIME);
        await reconcile();
        expect(syncNoteToTelegramPost).toHaveBeenCalledTimes(2);
    });
});
