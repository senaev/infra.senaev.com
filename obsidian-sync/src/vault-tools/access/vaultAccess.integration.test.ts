import { symlink } from 'node:fs/promises';

import {
    afterEach, beforeEach, describe, expect, it,
} from 'vitest';

import { createTestVault, type TestVault } from '../createTestVault.test-util';
import { listTool } from '../tools/listTool';
import { readTool } from '../tools/readTool';
import { searchTool } from '../tools/searchTool';

import { normalizeVaultPath } from './vaultAccess';

let vault: TestVault;

beforeEach(async () => {
    vault = await createTestVault({
        'Visible.md': 'secret word',
        'notes/Deep.md': 'secret word',
        '.obsidian/workspace.md': 'secret word',
        '.trash/Old.md': 'secret word',
        'plugins/senaev-personal-tools/README.md': 'secret word',
        'notes/node_modules/pkg/README.md': 'secret word',
        'notes/.hidden.md': 'secret word',
        'Drawing.excalidraw.md': 'secret word',
        'image.png': 'secret word',
    });
});

afterEach(async () => {
    await vault.remove();
});

describe('normalizeVaultPath', () => {
    it('reads a leading slash as the vault root and drops "./" and trailing slashes', () => {
        const normalizeVaultPathResult3 = normalizeVaultPath('/notes/Deep.md');

        expect(normalizeVaultPathResult3).toBe('notes/Deep.md');
        const normalizeVaultPathResult2 = normalizeVaultPath('./notes/');

        expect(normalizeVaultPathResult2).toBe('notes');
        const normalizeVaultPathResult = normalizeVaultPath('');

        expect(normalizeVaultPathResult).toBe('');
    });

    it('drops spaces around the argument', () => {
        const path = normalizeVaultPath(' /notes/Deep note.md ');

        expect(path).toBe('notes/Deep note.md');
    });

    it('rejects paths that climb out of the vault, and forbidden characters', () => {
        expect(() => normalizeVaultPath('../etc/passwd')).toThrow('outside the root folder');
        expect(() => normalizeVaultPath('notes/../../x.md')).toThrow('outside the root folder');
        expect(() => normalizeVaultPath('a\0b')).toThrow('forbidden character');
    });
});

describe('vault exclusions', () => {
    it('lists and searches only visible notes', async () => {
        const listed = await listTool(vault.config, { recursive: true });
        const searched = await searchTool(vault.config, { queries: ['secret'] });

        const entriesItems = listed.entries.map((entry) => entry.path);

        expect(entriesItems).toEqual([
            'notes/Deep.md',
            'Visible.md',
        ]);
        expect(searched.scannedFiles).toBe(2);
    });

    it('does not show excluded folders in a folder listing', async () => {
        const listed = await listTool(vault.config, {});

        const entriesItems = listed.entries.map((entry) => entry.path);

        expect(entriesItems).toEqual([
            'notes',
            'Visible.md',
        ]);
    });

    it.each([
        '.obsidian/workspace.md',
        'plugins/senaev-personal-tools/README.md',
        'notes/node_modules/pkg/README.md',
        'notes/.hidden.md',
        'Drawing.excalidraw.md',
    ])('refuses to read %s', async (path) => {
        const readResult = readTool(vault.config, { paths: [path] });

        await expect(readResult).rejects.toMatchObject({ code: 'forbidden_path' });
    });

    it('refuses to list an excluded folder', async () => {
        const listResult = listTool(vault.config, { folder: '.trash' });

        await expect(listResult).rejects.toMatchObject({ code: 'forbidden_path' });
    });

    it('never follows a symlink, to a file or to a folder', async () => {
        const workspacePath = vault.path('.obsidian/workspace.md');
        const linkPath = vault.path('Link.md');

        await symlink(workspacePath, linkPath);
        const pluginsPath = vault.path('plugins');
        const linkedFolderPath = vault.path('linked-folder');

        await symlink(pluginsPath, linkedFolderPath);

        const listed = await listTool(vault.config, { recursive: true });

        const entriesItems = listed.entries.map((entry) => entry.path);

        expect(entriesItems).toEqual([
            'notes/Deep.md',
            'Visible.md',
        ]);
        const readResult = readTool(vault.config, { paths: ['Link.md'] });

        await expect(readResult).rejects.toMatchObject({ code: 'forbidden_path' });
        const listResult = listTool(vault.config, { folder: 'linked-folder' });

        await expect(listResult).rejects.toMatchObject({ code: 'forbidden_path' });
    });
});
