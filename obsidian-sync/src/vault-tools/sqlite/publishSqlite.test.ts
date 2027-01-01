import { readFile } from 'node:fs/promises';

import { withCommandExecution } from 'senaev-utils/src/commands/test-utils/withCommandExecution.test-util';
import { MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import {
    afterEach, expect, it,
} from 'vitest';

import { createTestVault, type TestVault } from '../createTestVault.test-util';
import { hashBytes } from '../../vault-store/fileBytes';

import { publishSqlite } from './publishSqlite';

const ORIGINAL_BYTES = Buffer.from('original');
const ORIGINAL_HASH = hashBytes(ORIGINAL_BYTES);
let vault: TestVault | undefined;

afterEach(async () => {
    await vault?.remove();
    vault = undefined;
});

async function publish({
    expectedHash, bytes, path,
}: {
    expectedHash: string | null;
    bytes: Uint8Array;
    path: string;
}) {
    vault = await createTestVault({ 'data.sqlite': 'original' });
    const { config } = vault;
    const changedPaths = new Set<string>();
    const result = withCommandExecution({
        signal: new AbortController().signal,
        log: () => {},
        changedPaths,
    }, (execution) => publishSqlite({
        config,
        path,
        expectedHash,
        image: bytes,
        execution,
    }));

    return {
        result,
        changedPaths,
    };
}

async function readData(path = 'data.sqlite') {
    const absolutePath = vault!.path(path);

    return await readFile(absolutePath, 'utf8');
}

it('creates a new file, with its folder, when there is no expectedHash', async () => {
    const bytes = Buffer.from('created');
    const { result, changedPaths } = await publish({
        expectedHash: null,
        bytes,
        path: 'new/data.sqlite',
    });
    const createdHash = hashBytes(bytes);

    await expect(result).resolves.toEqual({
        hash: createdHash,
        size: 7,
    });
    const content = await readData('new/data.sqlite');
    const changed = [...changedPaths];

    expect(content).toBe('created');
    expect(changed).toEqual([
        'new',
        'new/data.sqlite',
    ]);
});

it('refuses to create a file that exists', async () => {
    const bytes = Buffer.from('created');
    const { result, changedPaths } = await publish({
        expectedHash: null,
        bytes,
        path: 'data.sqlite',
    });

    await expect(result).rejects.toMatchObject({ code: 'already_exists' });
    const content = await readData();

    expect(content).toBe('original');
    expect(changedPaths.size).toBe(0);
});

it('replaces the file and returns the hash and size of the new bytes', async () => {
    const bytes = Buffer.from('edited');
    const { result, changedPaths } = await publish({
        expectedHash: ORIGINAL_HASH,
        bytes,
        path: 'data.sqlite',
    });
    const editedHash = hashBytes(bytes);

    await expect(result).resolves.toEqual({
        hash: editedHash,
        size: 6,
    });
    const content = await readData();

    const changed = [...changedPaths];

    expect(content).toBe('edited');
    expect(changed).toEqual(['data.sqlite']);
});

it('refuses to save over a file that changed since it was read', async () => {
    const bytes = Buffer.from('edited');
    const staleHash = 'a'.repeat(64);
    const { result, changedPaths } = await publish({
        expectedHash: staleHash,
        bytes,
        path: 'data.sqlite',
    });

    await expect(result).rejects.toMatchObject({
        code: 'conflict',
        details: { currentHash: ORIGINAL_HASH },
    });
    const content = await readData();

    expect(content).toBe('original');
    expect(changedPaths.size).toBe(0);
});

it('refuses an edited database larger than the read limit and keeps the file', async () => {
    const bytes = new Uint8Array(MAX_FILE_BYTES + 1);
    const { result, changedPaths } = await publish({
        expectedHash: ORIGINAL_HASH,
        bytes,
        path: 'data.sqlite',
    });

    await expect(result).rejects.toMatchObject({ code: 'file_too_large' });
    const content = await readData();

    expect(content).toBe('original');
    expect(changedPaths.size).toBe(0);
});
