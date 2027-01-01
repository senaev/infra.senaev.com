import { symlink } from 'node:fs/promises';

import {
    afterEach, expect, it,
} from 'vitest';

import type { VaultFileManager } from '../vault-store/VaultFileManager';
import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';

import { OVERSIZE_THRESHOLD_BYTES, renderVaultInventory } from './vaultInventory';

let vault: TestVault | undefined;

afterEach(async () => {
    await vault?.remove();
    vault = undefined;
});

/** The sorted metric lines, without the comments. */
async function inventoryOf(files: Pick<VaultFileManager, 'list'>): Promise<string[]> {
    const text = await renderVaultInventory(files);

    return text.split('\n').filter((line) => line !== '' && !line.startsWith('#')).sort();
}

async function inventoryOfVault(files: Record<string, string | Uint8Array>): Promise<string[]> {
    vault = await createTestVault(files);

    return await inventoryOf(vault.config.files);
}

it('counts content and attachments by type and byte size, including the largest file path', async () => {
    const lines = await inventoryOfVault({
        'notes/a.md': 'hello',
        'notes/b.MD': 'world',
        'assets/2026.csv': 'id,name\n1,a\n',
        'assets/photo.webp': Buffer.alloc(32),
        'no-extension': Buffer.alloc(7),
        'unknown.zzzx': Buffer.alloc(9),
    });

    expect(lines).toEqual([
        'obsidian_vault_bytes_by_type{type="csv"} 12',
        'obsidian_vault_bytes_by_type{type="md"} 10',
        'obsidian_vault_bytes_by_type{type="no_extension"} 7',
        'obsidian_vault_bytes_by_type{type="other"} 9',
        'obsidian_vault_bytes_by_type{type="webp"} 32',
        'obsidian_vault_bytes_total 70',
        'obsidian_vault_files_by_type{type="csv"} 1',
        'obsidian_vault_files_by_type{type="md"} 2',
        'obsidian_vault_files_by_type{type="no_extension"} 1',
        'obsidian_vault_files_by_type{type="other"} 1',
        'obsidian_vault_files_by_type{type="webp"} 1',
        'obsidian_vault_files_total 6',
        'obsidian_vault_largest_file_bytes{path="assets/photo.webp",type="webp"} 32',
        'obsidian_vault_oversized_files 0',
    ]);
});

it('ignores hidden folders, trash, dependencies, hidden files, and symlinks', async () => {
    const ignored = Buffer.alloc(500);

    vault = await createTestVault({
        '.trash/ignored.csv': ignored,
        '.obsidian/ignored.csv': ignored,
        'node_modules/ignored.csv': ignored,
        'plugins/ignored.csv': ignored,
        '.hidden.csv': ignored,
        'normal/included.pdf': 'pdf',
    });
    const hiddenFilePath = vault.path('.hidden.csv');
    const hiddenFolderPath = vault.path('.obsidian');
    const fileLinkPath = vault.path('link.csv');
    const folderLinkPath = vault.path('linked-folder');

    await symlink(hiddenFilePath, fileLinkPath);
    await symlink(hiddenFolderPath, folderLinkPath);

    const lines = await inventoryOf(vault.config.files);

    expect(lines).toContain('obsidian_vault_files_total 1');
    expect(lines).toContain('obsidian_vault_bytes_total 3');
    expect(lines).toContain('obsidian_vault_largest_file_bytes{path="normal/included.pdf",type="pdf"} 3');
});

it('detects the exact early-warning threshold', async () => {
    const modifiedAt = new Date();
    const lines = await inventoryOf({
        list: () => Promise.resolve({
            files: [
                {
                    path: 'above.csv',
                    size: OVERSIZE_THRESHOLD_BYTES + 1,
                    modifiedAt,
                },
                {
                    path: 'below.csv',
                    size: OVERSIZE_THRESHOLD_BYTES,
                    modifiedAt,
                },
            ],
            folders: [],
        }),
    });

    expect(lines).toContain('obsidian_vault_largest_file_bytes{path="above.csv",type="csv"} 10000001');
    expect(lines).toContain('obsidian_vault_oversized_files 1');
});

it('picks the first path among the largest files', async () => {
    const lines = await inventoryOfVault({
        '1.csv': Buffer.alloc(13),
        '14.csv': Buffer.alloc(14),
        '0-same-size.csv': Buffer.alloc(14),
    });

    expect(lines).toContain('obsidian_vault_largest_file_bytes{path="0-same-size.csv",type="csv"} 14');
});

it('reports files and folders with a name that some devices cannot save', async () => {
    const lines = await inventoryOfVault({
        'notes/What?.md': 'a',
        'folder: one/normal.md': 'b',
        '.obsidian/hidden?.json': 'c',
    });

    expect(lines).toContain('obsidian_vault_forbidden_names{path="folder: one"} 2');
});

it('has no metric of forbidden names when all names are allowed', async () => {
    const lines = await inventoryOfVault({ 'notes/🤝 Meeting (1).md': 'a' });
    const text = lines.join('\n');

    expect(text).not.toContain('obsidian_vault_forbidden_names');
});

it('has only zero totals for an empty vault', async () => {
    const lines = await inventoryOfVault({});

    expect(lines).toEqual([
        'obsidian_vault_bytes_total 0',
        'obsidian_vault_files_total 0',
        'obsidian_vault_oversized_files 0',
    ]);
});
