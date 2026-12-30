import {
    describe, expect, it,
} from 'vitest';

import { isSyncedFile, isSyncedFolder } from './syncedPaths';

describe('isSyncedFile', () => {
    it.each([
        'note.md',
        'folder/image.png',
        'workspace.json',
        'plugins/senaev-personal-tools/telegram-sync-hashes.json',
        '.obsidian/app.json',
        '.obsidian/snippets/table.css',
        '.obsidian/themes/Minimal/theme.css',
        '.obsidian/plugins/another-plugin/data.json',
    ])('syncs %s and its folders', (path) => {
        const isSynced = isSyncedFile(path);
        const names = path.split('/');
        const folders = names.slice(1).map((_, index) => names.slice(0, index + 1).join('/'));
        const areFoldersSynced = folders.every(isSyncedFolder);

        expect(isSynced).toBe(true);
        expect(areFoldersSynced).toBe(true);
    });

    it.each([
        '.obsidian/workspace.json',
        '.obsidian/workspace-mobile.json',
        '.obsidian/notes.txt',
        '.obsidian/snippets/readme.md',
        '.obsidian/themes/Minimal/preview.png',
        '.obsidian/plugins/another-plugin/cache.json',
        '.obsidian/plugins/another-plugin/cache/data.json',
        '.obsidian/plugins/senaev-personal-tools/main.js',
        '.trash/note.md',
        'folder/.note.md.0a1b2c.tmp',
        'folder/node_modules/package/readme.md',
    ])('does not sync %s', (path) => {
        const isSynced = isSyncedFile(path);

        expect(isSynced).toBe(false);
    });
});

describe('isSyncedFolder', () => {
    it.each([
        '.git',
        'folder/node_modules',
        '.obsidian/cache',
        '.obsidian/snippets/folder',
        '.obsidian/plugins/another-plugin/cache',
        '.obsidian/plugins/node_modules',
        '.obsidian/plugins/senaev-personal-tools',
    ])('does not sync %s', (path) => {
        const isSynced = isSyncedFolder(path);

        expect(isSynced).toBe(false);
    });
});
