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

async function writeNote({
    name, text, time,
}: {
    name: string;
    text: string;
    time: Date;
}): Promise<void> {
    const path = vault.path(name);

    await writeFile(path, text);
    await utimes(path, time, time);
    vault.config.files.forgetContents([name]);
    await vault.saveDiskToIndex();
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
        await writeNote({
            name: 'tracked.md',
            text: TRACKED_NOTE,
            time: FIRST_TIME,
        });
        await writeNote({
            name: 'plain.md',
            text: 'Text',
            time: FIRST_TIME,
        });
        const readFrontmatter = vi.spyOn(vault.config.files, 'readFrontmatter');

        await reconcile();
        expect(syncNoteToTelegramPost).toHaveBeenCalledExactlyOnceWith(vault.config.files, 'tracked.md');
        expect(readFrontmatter).toHaveBeenCalledTimes(2);

        await reconcile();
        expect(readFrontmatter).toHaveBeenCalledTimes(2);

        await writeNote({
            name: 'tracked.md',
            text: `${TRACKED_NOTE} 2`,
            time: SECOND_TIME,
        });
        await reconcile();
        expect(readFrontmatter).toHaveBeenCalledTimes(3);
        expect(syncNoteToTelegramPost).toHaveBeenCalledTimes(2);
    });

    it('pushes a note that becomes tracked', async () => {
        await writeNote({
            name: 'note.md',
            text: 'Text',
            time: FIRST_TIME,
        });
        await reconcile();
        expect(syncNoteToTelegramPost).not.toHaveBeenCalled();

        await writeNote({
            name: 'note.md',
            text: TRACKED_NOTE,
            time: SECOND_TIME,
        });
        await reconcile();
        expect(syncNoteToTelegramPost).toHaveBeenCalledTimes(1);
    });

    it('tries a note again in the next pass after the disk failed, and goes on with the others', async () => {
        await writeNote({
            name: 'first.md',
            text: TRACKED_NOTE,
            time: FIRST_TIME,
        });
        await writeNote({
            name: 'second.md',
            text: TRACKED_NOTE,
            time: FIRST_TIME,
        });
        const diskError = new Error('EIO: i/o error');

        vi.spyOn(vault.config.files, 'readText').mockRejectedValueOnce(diskError);

        await reconcile();
        expect(syncNoteToTelegramPost).toHaveBeenCalledTimes(1);

        await reconcile();
        expect(syncNoteToTelegramPost).toHaveBeenCalledTimes(2);
        const trackedNotes = listTrackedNotes();

        expect(trackedNotes).toHaveLength(2);
    });

    it('forgets a note that is no longer tracked, and pushes it when the old version comes back', async () => {
        await writeNote({
            name: 'note.md',
            text: TRACKED_NOTE,
            time: FIRST_TIME,
        });
        await reconcile();
        await writeNote({
            name: 'note.md',
            text: 'Text',
            time: SECOND_TIME,
        });
        await reconcile();
        const trackedNotes = listTrackedNotes();

        expect(trackedNotes).toEqual([]);

        await writeNote({
            name: 'note.md',
            text: TRACKED_NOTE,
            time: FIRST_TIME,
        });
        await reconcile();
        expect(syncNoteToTelegramPost).toHaveBeenCalledTimes(2);
    });
});
