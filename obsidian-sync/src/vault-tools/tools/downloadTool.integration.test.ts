import {
    symlink, truncate, writeFile,
} from 'node:fs/promises';

import {
    afterEach, expect, it,
} from 'vitest';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';

import { createTestVault, type TestVault } from '../createTestVault.test-util';

import { downloadTool, readVaultFileResource } from './downloadTool';

let vault: TestVault;

afterEach(async () => {
    await vault?.remove();
});

it('downloads original PDF bytes and rejects a changed version', async () => {
    vault = await createTestVault({ 'payslips/a b.pdf': '' });
    const bytes = Buffer.from([
        0,
        255,
        128,
        10,
    ]);

    const aBPath = vault.path('payslips/a b.pdf');

    await writeFile(aBPath, bytes);
    const result = await downloadTool(vault.config, { path: 'payslips/a b.pdf' });

    expect(result.resource).toMatchObject({
        type: 'resource_link',
        name: 'a b.pdf',
        mimeType: 'application/pdf',
        size: 4,
    });
    const json = JSON.stringify(result);

    expect(json).not.toContain('blob');
    const read = await readVaultFileResource(vault.config, { uri: result.resource.uri });

    const buffer = Buffer.from(read.contents[0]?.blob ?? '', 'base64');

    expect(buffer).toEqual(bytes);

    await writeFile(aBPath, 'changed');
    const readVaultFileResourceResult = readVaultFileResource(vault.config, { uri: result.resource.uri });

    await expect(readVaultFileResourceResult).rejects.toMatchObject({ code: 'conflict' });
});

it.each([
    '../escape.pdf',
    '.obsidian/private.pdf',
    'plugins/a.pdf',
])('rejects forbidden download path %s', async (path) => {
    vault = await createTestVault({});
    const downloadResult = downloadTool(vault.config, { path });

    await expect(downloadResult).rejects.toMatchObject({ code: 'forbidden_path' });
});

it('rejects symlinks, missing files, oversized data and cancellation', async () => {
    vault = await createTestVault({ 'a.pdf': '' });
    const aPath2 = vault.path('a.pdf');
    const aliasPath = vault.path('alias.pdf');

    await symlink(aPath2, aliasPath);
    const downloadResult3 = downloadTool(vault.config, { path: 'alias.pdf' });

    await expect(downloadResult3).rejects.toMatchObject({ code: 'forbidden_path' });
    const downloadResult2 = downloadTool(vault.config, { path: 'missing.pdf' });

    await expect(downloadResult2).rejects.toMatchObject({ code: 'not_found' });
    const result = await downloadTool(vault.config, { path: 'a.pdf' });

    await truncate(aPath2, MAX_FILE_BYTES + 1);
    const downloadResult = downloadTool(vault.config, { path: 'a.pdf' });

    await expect(downloadResult).rejects.toMatchObject({ code: 'file_too_large' });
    const readVaultFileResourceResult = readVaultFileResource(vault.config, { uri: result.resource.uri });

    await expect(readVaultFileResourceResult).rejects.toMatchObject({ code: 'file_too_large' });
    const abort = new AbortController();

    abort.abort();
    const commandExecution = createCommandExecution({ signal: abort.signal });
    const downloadResult4 = downloadTool(vault.config, { path: 'a.pdf' }, commandExecution);

    await expect(downloadResult4).rejects.toThrow();
});

it.each([
    'https://example.com/a.pdf',
    `obsidian-vault://file/%ZZ?sha256=${'a'.repeat(64)}`,
])('rejects invalid resource URI %s', async (uri) => {
    vault = await createTestVault({});
    const readVaultFileResourceResult = readVaultFileResource(vault.config, { uri });

    await expect(readVaultFileResourceResult).rejects.toMatchObject({ code: 'invalid_arguments' });
});
