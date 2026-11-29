import { createHash } from 'node:crypto';
import {
    symlink, truncate, writeFile,
} from 'node:fs/promises';

import {
    afterEach, expect, it,
} from 'vitest';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import { createTestVault, type TestVault } from '../createTestVault';
import { MAX_FILE_BYTES } from '../access/vaultFiles';

import {
    downloadTool, downloadChunkTool, DOWNLOAD_CHUNK_BYTES,
} from './downloadTool';

let vault: TestVault;

afterEach(() => {
    return vault?.remove();
});

it.each([
    0,
    1,
    DOWNLOAD_CHUNK_BYTES - 1,
    DOWNLOAD_CHUNK_BYTES,
    DOWNLOAD_CHUNK_BYTES + 1,
    65536 + 71,
])('reconstructs all %i bytes and advertises metadata without file contents', async (size) => {
    vault = await createTestVault({ 'files/a.PDF': '' });
    const items = Array.from({ length: size }, (_, i) => {
        return (i + Math.floor(i / 65536)) % 256;
    });
    const original = Buffer.from(items);

    const aPath = vault.path('files/a.PDF');

    await writeFile(aPath, original);
    const metadata = await downloadTool(vault.config, { path: 'files/a.PDF' });
    const hash = createHash('sha256').update(original).digest('hex');

    const ceilResult = Math.ceil(size / DOWNLOAD_CHUNK_BYTES);

    expect(metadata).toMatchObject({
        path: 'files/a.PDF',
        name: 'a.PDF',
        mimeType: 'application/pdf',
        size,
        hash,
        chunkSize: DOWNLOAD_CHUNK_BYTES,
        chunkCount: Math.max(1, ceilResult),
    });
    expect(metadata).not.toHaveProperty('data');
    expect(metadata).not.toHaveProperty('bytes');
    const parts: Buffer[] = [];

    for (let chunkIndex = 0; chunkIndex < metadata.chunkCount; chunkIndex++) {
        const result = await downloadChunkTool(vault.config, {
            path: metadata.path,
            expectedHash: hash,
            chunkIndex,
        });
        const decoded = Buffer.from(result.data, 'base64');

        expect(result).toMatchObject({
            hash,
            size,
            chunkIndex,
            chunkCount: metadata.chunkCount,
            offset: chunkIndex * DOWNLOAD_CHUNK_BYTES,
            byteCount: decoded.length,
            encoding: 'base64',
            isLast: chunkIndex === metadata.chunkCount - 1,
        });
        expect(decoded.length).toBeLessThanOrEqual(DOWNLOAD_CHUNK_BYTES);
        expect(JSON.stringify(result).length).toBeLessThan(30000);
        parts.push(decoded);
    }

    const concatResult = Buffer.concat(parts);

    expect(concatResult).toEqual(original);
    const digestResult = createHash('sha256').update(concatResult).digest('hex');

    expect(digestResult).toBe(hash);
    const downloadChunkResult = downloadChunkTool(vault.config, {
        path: metadata.path,
        expectedHash: hash,
        chunkIndex: metadata.chunkCount,
    });

    await expect(downloadChunkResult).rejects.toMatchObject({ code: 'invalid_arguments' });
});

it('rejects changed bytes even when size and the requested chunk are unchanged', async () => {
    vault = await createTestVault({ 'a.bin': '' });
    const bytes = Buffer.alloc(DOWNLOAD_CHUNK_BYTES + 1, 65);

    const aPath = vault.path('a.bin');

    await writeFile(aPath, bytes);
    const metadata = await downloadTool(vault.config, { path: 'a.bin' });

    bytes[bytes.length - 1] = 66;

    await writeFile(aPath, bytes);
    const downloadChunkResult = downloadChunkTool(vault.config, {
        path: 'a.bin',
        expectedHash: metadata.hash,
        chunkIndex: 0,
    });

    await expect(downloadChunkResult).rejects.toMatchObject({
        code: 'conflict',
        details: {
            reason: 'version_changed',
            retryable: false,
        },
    });
});

it.each([
    -1,
    0.5,
    '0',
    null,
    undefined,
    Infinity,
    Number.MAX_SAFE_INTEGER,
])('rejects invalid chunk index %s', async (chunkIndex) => {
    vault = await createTestVault({});
    const downloadChunkResult = downloadChunkTool(vault.config, {
        path: 'a.bin',
        expectedHash: 'a'.repeat(64),
        chunkIndex,
    });

    await expect(downloadChunkResult).rejects.toMatchObject({ code: 'invalid_arguments' });
});

it.each([
    '',
    'a'.repeat(63),
    'A'.repeat(64),
    'z'.repeat(64),
])('rejects invalid hashes', async (expectedHash) => {
    vault = await createTestVault({});
    const downloadChunkResult = downloadChunkTool(vault.config, {
        path: 'a.bin',
        expectedHash,
        chunkIndex: 0,
    });

    await expect(downloadChunkResult).rejects.toMatchObject({ code: 'invalid_arguments' });
});

it('rejects excluded, traversing, symbolic, missing and oversized files', async () => {
    vault = await createTestVault({ 'a.bin': '' });
    const args = {
        expectedHash: 'a'.repeat(64),
        chunkIndex: 0,
    };

    for (const path of [
        '../a.bin',
        '.obsidian/a.bin',
        'plugins/a.bin',
    ]) {
        const downloadChunkResult3 = downloadChunkTool(vault.config, {
            ...args,
            path,
        });

        await expect(downloadChunkResult3).rejects.toMatchObject({ code: 'forbidden_path' });
    }

    const aPath2 = vault.path('a.bin');
    const aliasPath = vault.path('alias.bin');

    await symlink(aPath2, aliasPath);
    const downloadChunkResult4 = downloadChunkTool(vault.config, {
        ...args,
        path: 'alias.bin',
    });

    await expect(downloadChunkResult4).rejects.toMatchObject({ code: 'forbidden_path' });
    const downloadChunkResult2 = downloadChunkTool(vault.config, {
        ...args,
        path: 'missing.bin',
    });

    await expect(downloadChunkResult2).rejects.toMatchObject({ code: 'not_found' });

    await truncate(aPath2, MAX_FILE_BYTES + 1);
    const downloadChunkResult = downloadChunkTool(vault.config, {
        ...args,
        path: 'a.bin',
    });

    await expect(downloadChunkResult).rejects.toMatchObject({ code: 'file_too_large' });
});

it('honours cancellation while hashing before returning bytes', async () => {
    vault = await createTestVault({ 'a.bin': '' });
    const aPath = vault.path('a.bin');
    const buffer = Buffer.alloc(128000);

    await writeFile(aPath, buffer);
    const metadata = await downloadTool(vault.config, { path: 'a.bin' });
    const abort = new AbortController();
    const execution = createCommandExecution({ signal: abort.signal });
    const checkpoint = execution.checkpoint.bind(execution);
    let calls = 0;

    execution.checkpoint = async () => {
        if (++calls === 2) {
            abort.abort();
        }

        await checkpoint();
    };

    const downloadChunkResult = downloadChunkTool(vault.config, {
        path: 'a.bin',
        expectedHash: metadata.hash,
        chunkIndex: 0,
    }, execution);

    await expect(downloadChunkResult).rejects.toThrow();
    expect((await downloadTool(vault.config, { path: 'a.bin' })).hash).toBe(metadata.hash);
});

it('accepts the final partial chunk at the maximum file size', async () => {
    vault = await createTestVault({ 'max.bin': '' });
    const maxPath = vault.path('max.bin');

    await truncate(maxPath, MAX_FILE_BYTES);
    const metadata = await downloadTool(vault.config, { path: 'max.bin' });
    const last = await downloadChunkTool(vault.config, {
        path: 'max.bin',
        expectedHash: metadata.hash,
        chunkIndex: metadata.chunkCount - 1,
    });

    expect(last.byteCount).toBe(MAX_FILE_BYTES - last.offset);
    const buffer = Buffer.from(last.data, 'base64');
    const buffer2 = Buffer.alloc(last.byteCount);

    expect(buffer).toEqual(buffer2);
    expect(last.isLast).toBe(true);
});

it('bounds parallel hashing and releases admission after completion', async () => {
    vault = await createTestVault({ 'a.bin': 'content' });
    let release!: () => void;
    let entered!: () => void;
    let count = 0;
    const barrier = new Promise<void>((resolve) => {
        release = resolve;
    });
    const started = new Promise<void>((resolve) => {
        entered = resolve;
    });
    const paused = () => {
        const execution = createCommandExecution();
        const checkpoint = execution.checkpoint.bind(execution);
        let first = true;

        execution.checkpoint = async () => {
            if (first) {
                first = false;
                if (++count === 2) {
                    entered();
                }

                await barrier;
            }

            await checkpoint();
        };

        return execution;
    };
    const firstExecution = paused();
    const firstRequest = downloadTool(vault.config, { path: 'a.bin' }, firstExecution);
    const secondExecution = paused();
    const secondRequest = downloadTool(vault.config, { path: 'a.bin' }, secondExecution);
    const requests = [
        firstRequest,
        secondRequest,
    ];

    try {
        await started;
        const downloadResult = downloadTool(vault.config, { path: 'a.bin' });

        await expect(downloadResult).rejects.toMatchObject({
            code: 'conflict',
            details: {
                reason: 'download_capacity',
                retryable: true,
            },
        });
        release();
        await Promise.all(requests);
        expect((await downloadTool(vault.config, { path: 'a.bin' })).size).toBe(7);
    } finally {
        release();
        await Promise.allSettled(requests);
    }
});
