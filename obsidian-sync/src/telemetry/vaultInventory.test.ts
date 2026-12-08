import {
    mkdir, mkdtemp, rm, symlink, writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
    afterEach, beforeEach, expect, it,
} from 'vitest';

import {
    OVERSIZE_THRESHOLD_BYTES, renderVaultMetrics, scanVaultInventory,
} from './vaultInventory';

let root: string;
let external: string;

beforeEach(async () => {
    const tempDir = tmpdir();
    const vaultFileInventoryPath = join(tempDir, 'vault-file-inventory-');

    root = await mkdtemp(vaultFileInventoryPath);
    const tempDir2 = tmpdir();
    const vaultInventoryOutsidePath = join(tempDir2, 'vault-inventory-outside-');

    external = await mkdtemp(vaultInventoryOutsidePath);
});

afterEach(async () => {
    await Promise.all([
        rm(root, {
            recursive: true,
            force: true,
        }),
        rm(external, {
            recursive: true,
            force: true,
        }),
    ]);
});

it('counts content and attachments by type and byte size, including the largest file path', async () => {
    const notesPath = join(root, 'notes');

    await mkdir(notesPath, { recursive: true });
    const assetsPath = join(root, 'assets');

    await mkdir(assetsPath, { recursive: true });
    const notesAPath = join(root, 'notes', 'a.md');

    await writeFile(notesAPath, 'hello');
    const notesBPath = join(root, 'notes', 'b.MD');

    await writeFile(notesBPath, 'world');
    const filePath7 = join(root, 'assets', '2026.csv');

    await writeFile(filePath7, 'id,name\n1,a\n');
    const photoPath = join(root, 'assets', 'photo.webp');
    const buffer3 = Buffer.alloc(32);

    await writeFile(photoPath, buffer3);
    const noExtensionPath = join(root, 'no-extension');
    const buffer = Buffer.alloc(7);

    await writeFile(noExtensionPath, buffer);
    const unknownPath = join(root, 'unknown.zzzx');
    const buffer2 = Buffer.alloc(9);

    await writeFile(unknownPath, buffer2);

    const result = await scanVaultInventory(root);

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

it('ignores hidden folders, trash, dependencies, hidden files, and symlinks outside the vault', async () => {
    const filePath2 = join(root, '.trash');

    await mkdir(filePath2, { recursive: true });
    const filePath5 = join(root, '.obsidian');

    await mkdir(filePath5, { recursive: true });
    const nodeModulesPath = join(root, 'node_modules');

    await mkdir(nodeModulesPath, { recursive: true });
    const pluginsPath = join(root, 'plugins');

    await mkdir(pluginsPath, { recursive: true });
    const normalPath = join(root, 'normal');

    await mkdir(normalPath, { recursive: true });

    for (const folder of [
        '.trash',
        '.obsidian',
        'node_modules',
        'plugins',
    ]) {
        const ignoredPath = join(root, folder, 'ignored.csv');
        const buffer3 = Buffer.alloc(500);

        await writeFile(ignoredPath, buffer3);
    }

    const hiddenPath = join(root, '.hidden.csv');
    const buffer = Buffer.alloc(500);

    await writeFile(hiddenPath, buffer);
    const includedPath = join(root, 'normal', 'included.pdf');

    await writeFile(includedPath, 'pdf');
    const privatePath = join(external, 'private.pdf');
    const buffer2 = Buffer.alloc(600);

    await writeFile(privatePath, buffer2);
    const privatePath2 = join(external, 'private.pdf');
    const externalPath = join(root, 'external.pdf');

    await symlink(privatePath2, externalPath);
    const outsideFolderPath = join(root, 'outside-folder');

    await symlink(external, outsideFolderPath);

    const result = await scanVaultInventory(root);

    expect(result.totalFiles).toBe(1);
    expect(result.totalBytes).toBe(3);
    expect(result.largest?.path).toBe('normal/included.pdf');
});

it('detects the exact early-warning threshold and escapes metric label values', async () => {
    const name = 'a"\\\n.csv';

    const filePath = join(root, name);
    const buffer = Buffer.alloc(OVERSIZE_THRESHOLD_BYTES + 1);

    await writeFile(filePath, buffer);
    const belowPath = join(root, 'below.csv');
    const buffer2 = Buffer.alloc(OVERSIZE_THRESHOLD_BYTES);

    await writeFile(belowPath, buffer2);

    const result = await scanVaultInventory(root);

    expect(result.oversizedFiles).toBe(1);
    expect(result.largest?.bytes).toBe(4_500_001);
    const vaultMetrics2 = renderVaultMetrics(result);

    expect(vaultMetrics2).toContain('obsidian_vault_largest_file_bytes{path="a\\"\\\\\\n.csv",type="csv"} 4500001');
    const vaultMetrics = renderVaultMetrics(result);

    expect(vaultMetrics).toContain('obsidian_vault_oversized_files 1');
});

it('picks the first path among the largest files, and refuses invalid roots', async () => {
    for (let i = 0; i < 15; i++) {
        const filePath = join(root, `${i}.csv`);
        const buffer = Buffer.alloc(i);

        await writeFile(filePath, buffer);
    }

    const sameSizePath = join(root, '0-same-size.csv');
    const buffer2 = Buffer.alloc(14);

    await writeFile(sameSizePath, buffer2);

    const result = await scanVaultInventory(root);

    expect(result.totalFiles).toBe(16);
    expect(result.largest).toEqual({
        path: '0-same-size.csv',
        bytes: 14,
        type: 'csv',
    });
    const missingPath = join(root, 'missing');
    const scanVaultInventoryResult = scanVaultInventory(missingPath);

    await expect(scanVaultInventoryResult).rejects.toThrow();
});

it('returns no fake largest-file metric for an empty vault', async () => {
    const result = await scanVaultInventory(root);

    expect(result.largest).toBeNull();
    expect(result.totalFiles).toBe(0);
    const vaultMetrics = renderVaultMetrics(result);

    expect(vaultMetrics).not.toMatch(/^obsidian_vault_largest_file_bytes\{/mu);
});
