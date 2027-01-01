import {
    afterEach, describe, expect, it, vi,
} from 'vitest';

import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';

import { startFindingLinks } from './startFindingLinks';

const logger = vi.hoisted(() => {
    return {
        error: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
    };
});

vi.mock('../logger', () => {
    return { logger };
});

let vault: TestVault;

async function notesWithLinksLine(): Promise<string | undefined> {
    const metrics = await vault.store.renderMetrics();

    return metrics.split('\n').find((line) => line.startsWith('obsidian_vault_store_memory_notes_with_links '));
}

describe('startFindingLinks', () => {
    afterEach(async () => {
        vi.clearAllMocks();
        await vault.remove();
    });

    it('finds the links of all notes, also after a note that is not text', async () => {
        vault = await createTestVault({
            'a.md': '[[b]]',
            'binary.md': 'a\0b',
            'folder/c.md': 'no links',
        });

        const search = startFindingLinks(vault.store);

        await vi.waitFor(() => expect(logger.info).toHaveBeenCalled());
        await search.close();
        const line = await notesWithLinksLine();

        expect(line).toBe('obsidian_vault_store_memory_notes_with_links 2');
        expect(logger.warn.mock.calls).toEqual([
            [
                { path: 'binary.md' },
                '⚠️ Could not read the links of a note',
            ],
        ]);
    });

    it('stops without a warning when the service stops', async () => {
        vault = await createTestVault({ 'a.md': '[[b]]' });

        const search = startFindingLinks(vault.store);

        await search.close();
        const line = await notesWithLinksLine();

        expect(line).toBe('obsidian_vault_store_memory_notes_with_links 0');
        expect(logger.warn).not.toHaveBeenCalled();
    });
});
