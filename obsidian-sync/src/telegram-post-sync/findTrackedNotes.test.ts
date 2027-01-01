import {
    afterEach, expect, it, vi,
} from 'vitest';

import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';

import { findTrackedNotes } from './findTrackedNotes';
import { readNoteTracking } from './readNoteTracking';

const logger = vi.hoisted(() => {
    return {
        info: vi.fn(),
        warn: vi.fn(),
    };
});

vi.mock('../logger', () => {
    return { logger };
});

let vault: TestVault;

afterEach(async () => {
    vi.clearAllMocks();
    await vault.remove();
});

it('finds the notes with the tracking key outside the ignored folders', async () => {
    const note = '---\ntelegram-post-clone: https://t.me/c/123/4\n---\nText';

    vault = await createTestVault({
        'folder/tracked.md': note,
        'plain.md': 'telegram-post-clone: https://t.me/c/123/4',
        'other.md': '---\naliases: [a]\n---\n',
        '.trash/removed.md': note,
    });

    const paths = await findTrackedNotes(vault.config.files);

    expect(paths).toEqual(['folder/tracked.md']);
});

it('reads the links and the aliases of a tracked note', async () => {
    const content = '---\naliases: ["a, b"]\ntelegram-post-clone:\n  - https://t.me/c/123/4\n  - typo\n---\nText';

    vault = await createTestVault({ 'note.md': content });

    const result = await readNoteTracking(vault.config.files, 'note.md');

    expect(result).toMatchObject({
        tracked: {
            relativePath: 'note.md',
            targets: [{ link: 'https://t.me/c/123/4' }],
        },
        aliases: ['a, b'],
        content,
    });
});

it('does not read the text of a note that is not tracked', async () => {
    vault = await createTestVault({ 'note.md': 'Text' });
    const { files } = vault.config;
    const readText = vi.spyOn(files, 'readText');

    const result = await readNoteTracking(files, 'note.md');

    expect(result).toBeNull();
    expect(readText).not.toHaveBeenCalled();
});

it('does not track a note with broken frontmatter, and does not log its text', async () => {
    vault = await createTestVault({ 'note.md': '---\ntelegram-post-clone: [secret\n---\nText' });

    const result = await readNoteTracking(vault.config.files, 'note.md');

    expect(result).toBeNull();
    expect(logger.warn.mock.calls).toEqual([
        [
            {
                code: 'conflict',
                relativePath: 'note.md',
            },
            '⚠️ Could not read note, so it will not be synced',
        ],
    ]);
});
