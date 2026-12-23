import { readFile } from 'node:fs/promises';

import { hashContent } from 'senaev-utils/src/files/contentHash';
import {
    afterEach, describe, expect, it,
} from 'vitest';

import { createTestVault, type TestVault } from './createTestVault.test-util';
import { deleteTool } from './tools/deleteTool';
import { linksTool } from './tools/linksTool';
import { moveTool } from './tools/moveTool';

let vault: TestVault | undefined;

afterEach(async () => {
    await vault?.remove();
    vault = undefined;
});

describe('encoded backlinks', () => {
    it.each([
        [
            'Target.md',
            '[ref](T%61rget.md)',
        ],
        [
            'Заметка.md',
            '[ref](%D0%97аметка.md)',
        ],
        [
            'Target space.md',
            '[ref](Target%20space.md)',
        ],
        [
            'A&B.md',
            '[ref](A&amp;B.md)',
        ],
        [
            'Target.md',
            '[ref](T&#x61;rget.md)',
        ],
    ])('finds and rewrites a partially encoded link to %s', async (path, content) => {
        vault = await createTestVault({
            [path]: 'original',
            'Backlink.md': content,
        });
        const before = await linksTool(vault.config, {
            path,
            direction: 'backlinks',
        });

        expect(before.backlinks?.totalLinks).toBe(1);
        const moved = await moveTool(vault.config, {
            path,
            newPath: 'Moved.md',
        });

        expect(moved.rewrittenLinks).toBe(1);
        const after = await linksTool(vault.config, {
            path: 'Moved.md',
            direction: 'backlinks',
        });

        expect(after.backlinks?.totalLinks).toBe(1);
        const backlinkPath = vault.path('Backlink.md');
        const backlinkContents = await readFile(backlinkPath, 'utf8');

        expect(backlinkContents).toContain('Moved');
    });

    it('reports an encoded link to a deleted note', async () => {
        vault = await createTestVault({
            'A&B.md': 'original',
            'Backlink.md': '[ref](A&amp;B.md)',
        });
        const deleted = await deleteTool(vault.config, {
            path: 'A&B.md',
            expectedHash: hashContent('original'),
        });

        expect(deleted.backlinks).toEqual([
            {
                path: 'Backlink.md',
                line: 1,
            },
        ]);
    });
});
