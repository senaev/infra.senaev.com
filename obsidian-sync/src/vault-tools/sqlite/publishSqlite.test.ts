import { readFile } from 'node:fs/promises';

import { withCommandExecution } from 'senaev-utils/src/commands/test-utils/withCommandExecution.test-util';
import {
    afterEach, expect, it,
} from 'vitest';

import { MAX_FILE_BYTES } from '../access/vaultFiles';
import { createTestVault, type TestVault } from '../createTestVault.test-util';

import { publishSqlite } from './publishSqlite';

let vault: TestVault | undefined;

afterEach(async () => {
    await vault?.remove();
    vault = undefined;
});

it('refuses an edited database larger than the read limit and keeps the file', async () => {
    vault = await createTestVault({ 'data.sqlite': 'original' });
    const { config } = vault;
    const changedPaths = new Set<string>();
    const result = withCommandExecution({
        signal: new AbortController().signal,
        log: () => {},
        changedPaths,
    }, (execution) => publishSqlite({
        config,
        path: 'data.sqlite',
        expectedHash: 'a'.repeat(64),
        bytes: new Uint8Array(MAX_FILE_BYTES + 1),
        execution,
    }));

    await expect(result).rejects.toMatchObject({ code: 'file_too_large' });
    const absolutePath = vault.path('data.sqlite');
    const content = await readFile(absolutePath, 'utf8');

    expect(content).toBe('original');
    expect(changedPaths.size).toBe(0);
});
