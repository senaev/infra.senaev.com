import { readFile } from 'node:fs/promises';

import { createTelegramRichMessage } from 'senaev-utils/src/utils/TelegramApi/createTelegramRichMessage';
import { editTelegramRichMessage } from 'senaev-utils/src/utils/TelegramApi/editTelegramRichMessage';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';
import { TELEGRAM_SYNC_HASHES_FILE_PATH } from '../vaultPaths';

import { reportSyncError } from './reportSyncError';
import { syncNoteToTelegramPost } from './syncNoteToTelegramPost';

vi.mock('../logger', () => {
    return {
        logger: {
            info: vi.fn(),
            warn: vi.fn(),
        },
    };
});
vi.mock('senaev-utils/src/utils/TelegramApi/createTelegramRichMessage', () => {
    return { createTelegramRichMessage: vi.fn() };
});
vi.mock('senaev-utils/src/utils/TelegramApi/editTelegramRichMessage', () => {
    return { editTelegramRichMessage: vi.fn() };
});
vi.mock('./reportSyncError', () => {
    return { reportSyncError: vi.fn() };
});

let vault: TestVault;

function readVaultText(path: string): Promise<string> {
    const absolutePath = vault.path(path);

    return readFile(absolutePath, 'utf8');
}

beforeEach(() => {
    vi.mocked(createTelegramRichMessage).mockReset().mockResolvedValue(7);
    vi.mocked(editTelegramRichMessage).mockReset().mockResolvedValue('updated');
    vi.mocked(reportSyncError).mockReset();
});

afterEach(async () => {
    await vault.remove();
});

describe('syncNoteToTelegramPost', () => {
    it('publishes a note with its image, writes the link back and does not push it again', async () => {
        vault = await createTestVault({
            'new.md': '---\ntelegram-post-clone: https://t.me/c/123\n---\n# Title\n\n![[cat.png]]',
            'images/cat.png': 'cat',
        });
        const { files } = vault.config;

        await syncNoteToTelegramPost(files, 'new.md');

        const expectedMessage = expect.objectContaining({
            chatId: '-100123',
            media: [
                {
                    id: 'img0',
                    fileName: 'cat.png',
                    content: Buffer.from('cat'),
                },
            ],
        });

        expect(createTelegramRichMessage).toHaveBeenCalledExactlyOnceWith(expectedMessage);
        const note = await readVaultText('new.md');

        expect(note).toContain('telegram-post-clone: https://t.me/c/123/7\n');

        await syncNoteToTelegramPost(files, 'new.md');
        expect(createTelegramRichMessage).toHaveBeenCalledTimes(1);
        expect(editTelegramRichMessage).not.toHaveBeenCalled();
        expect(reportSyncError).not.toHaveBeenCalled();
    });

    it('does not publish a post when its link could not be written back to the note', async () => {
        vault = await createTestVault({
            'alias.md': '---\nchannel: &channel https://t.me/c/123\ntelegram-post-clone: *channel\n---\nText',
        });

        await syncNoteToTelegramPost(vault.config.files, 'alias.md');

        expect(createTelegramRichMessage).not.toHaveBeenCalled();
        expect(reportSyncError).toHaveBeenCalledTimes(1);
    });

    it('saves the hashes of two notes that are pushed at the same time', async () => {
        const note = '---\ntelegram-post-clone: https://t.me/c/123/4\n---\nText';

        vault = await createTestVault({
            'first.md': note,
            'second.md': note,
        });
        const { files } = vault.config;

        await Promise.all([
            syncNoteToTelegramPost(files, 'first.md'),
            syncNoteToTelegramPost(files, 'second.md'),
        ]);

        const savedText = await readVaultText(TELEGRAM_SYNC_HASHES_FILE_PATH);
        const hashes: unknown = JSON.parse(savedText);

        expect(hashes).toHaveProperty(['first.md']);
        expect(hashes).toHaveProperty(['second.md']);
    });
});
