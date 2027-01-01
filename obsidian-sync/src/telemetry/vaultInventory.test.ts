import { symlink } from 'node:fs/promises';

import {
    afterEach, expect, it,
} from 'vitest';

import type { VaultFileManager } from '../vault-store/VaultFileManager';
import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';

import {
    OVERSIZE_THRESHOLD_BYTES, renderVaultMetrics, scanVaultInventory, type VaultInventory,
} from './vaultInventory';

let vault: TestVault | undefined;

afterEach(async () => {
    await vault?.remove();
    vault = undefined;
});

async function scan(files: Record<string, string | Uint8Array>): Promise<VaultInventory> {
    vault = await createTestVault(files);

    return await scanVaultInventory(vault.config.files);
}

it('counts content and attachments by type and byte size, including the largest file path', async () => {
    const result = await scan({
        'notes/a.md': 'hello',
        'notes/b.MD': 'world',
        'assets/2026.csv': 'id,name\n1,a\n',
        'assets/photo.webp': Buffer.alloc(32),
        'no-extension': Buffer.alloc(7),
        'unknown.zzzx': Buffer.alloc(9),
    });

    expect(result.totalFiles).toBe(6);
    expect(result.totalBytes).toBe(5 + 5 + 12 + 32 + 7 + 9);
    expect(result.byType).toEqual({
        md: {
            files: 2,
            bytes: 10,
        },
        csv: {
            files: 1,
            bytes: 12,
        },
        webp: {
            files: 1,
            bytes: 32,
        },
        no_extension: {
            files: 1,
            bytes: 7,
        },
        other: {
            files: 1,
            bytes: 9,
        },
    });
    expect(result.largest).toEqual({
        path: 'assets/photo.webp',
        bytes: 32,
        type: 'webp',
    });
    expect(result.oversizedFiles).toBe(0);
    const vaultMetrics = renderVaultMetrics(result);

    expect(vaultMetrics).toContain('obsidian_vault_largest_file_bytes{path="assets/photo.webp",type="webp"} 32');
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

    const result = await scanVaultInventory(vault.config.files);

    expect(result.totalFiles).toBe(1);
    expect(result.totalBytes).toBe(3);
    expect(result.largest?.path).toBe('normal/included.pdf');
});

it('detects the exact early-warning threshold and escapes metric label values', async () => {
    const time = new Date();
    const result = await scanVaultInventory({
        listWithStats: () => Promise.resolve({
            files: [
                {
                    path: 'a"\\\n.csv',
                    size: OVERSIZE_THRESHOLD_BYTES + 1,
                    createdAt: time,
                    modifiedAt: time,
                },
                {
                    path: 'below.csv',
                    size: OVERSIZE_THRESHOLD_BYTES,
                    createdAt: time,
                    modifiedAt: time,
                },
            ],
            folders: [],
            errors: [],
        }),
    });

    expect(result.oversizedFiles).toBe(1);
    expect(result.largest?.bytes).toBe(10_000_001);
    const vaultMetrics = renderVaultMetrics(result);

    expect(vaultMetrics).toContain('obsidian_vault_largest_file_bytes{path="a\\"\\\\\\n.csv",type="csv"} 10000001');
    expect(vaultMetrics).toContain('obsidian_vault_oversized_files 1');
});

it('picks the first path among the largest files', async () => {
    const result = await scan({
        '1.csv': Buffer.alloc(13),
        '14.csv': Buffer.alloc(14),
        '0-same-size.csv': Buffer.alloc(14),
    });

    expect(result.largest).toEqual({
        path: '0-same-size.csv',
        bytes: 14,
        type: 'csv',
    });
});

it('reports files and folders with a name that some devices cannot save', async () => {
    const result = await scan({
        'notes/What?.md': 'a',
        'folder: one/normal.md': 'b',
        '.obsidian/hidden?.json': 'c',
    });

    expect(result.forbiddenNames).toEqual([
        'folder: one',
        'notes/What?.md',
    ]);
    const vaultMetrics = renderVaultMetrics(result);

    expect(vaultMetrics).toContain('obsidian_vault_forbidden_names{path="folder: one"} 2');
});

it('has no metric of forbidden names when all names are allowed', async () => {
    const result = await scan({ 'notes/🤝 Meeting (1).md': 'a' });
    const vaultMetrics = renderVaultMetrics(result);

    expect(vaultMetrics).not.toContain('obsidian_vault_forbidden_names{');
});

it('refuses a missing vault', async () => {
    const removedVault = await createTestVault({});

    await removedVault.remove();
    const scanning = scanVaultInventory(removedVault.config.files);

    await expect(scanning).rejects.toMatchObject({ code: 'not_found' });
});

/** A vault with no files where the folder `notes` could not be read. */
function filesWithFolderError(code: string): Pick<VaultFileManager, 'listWithStats'> {
    const error = Object.assign(new Error(code), { code });

    return {
        listWithStats: () => Promise.resolve({
            files: [],
            folders: [],
            errors: [
                {
                    path: 'notes',
                    error,
                },
            ],
        }),
    };
}

it('fails when a folder cannot be read, instead of reporting too few files', async () => {
    const files = filesWithFolderError('EACCES');
    const scanning = scanVaultInventory(files);

    await expect(scanning).rejects.toThrow('Could not read the folder "notes"');
});

it('accepts that a folder was removed during the scan', async () => {
    const files = filesWithFolderError('ENOENT');
    const result = await scanVaultInventory(files);

    expect(result.totalFiles).toBe(0);
});

it('returns no fake largest-file metric for an empty vault', async () => {
    const result = await scan({});

    expect(result.largest).toBeNull();
    expect(result.totalFiles).toBe(0);
    const vaultMetrics = renderVaultMetrics(result);

    expect(vaultMetrics).not.toMatch(/^obsidian_vault_largest_file_bytes\{/mu);
});
