import {
    describe, expect, it,
} from 'vitest';

import { isSyncedPath } from './isSyncedPath';

describe('isSyncedPath', () => {
    it.each([
        'note.md',
        'folder/image.png',
        'workspace.json',
        '.obsidian',
        '.obsidian/app.json',
        '.obsidian/plugins/another-plugin/data.json',
    ])('syncs %s', (path) => {
        const isSynced = isSyncedPath(path);

        expect(isSynced).toBe(true);
    });

    it.each([
        '.obsidian/workspace.json',
        '.obsidian/workspace-mobile.json',
        '.obsidian/plugins/senaev-personal-tools',
        '.trash',
        '.git',
        'folder/.note.md.0a1b2c.tmp',
        'folder/node_modules',
        '.obsidian/plugins/another-plugin/node_modules',
    ])('does not sync %s', (path) => {
        const isSynced = isSyncedPath(path);

        expect(isSynced).toBe(false);
    });
});
