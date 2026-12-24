import { writeFile } from 'node:fs/promises';

import {
    afterAll, beforeAll, describe, expect, it, vi,
} from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';

import * as downloadModule from '../vault-tools/tools/downloadTool';
import { downloadTool } from '../vault-tools/tools/downloadTool';
import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';
import { logger } from '../logger';

import { registerVaultToolRoutes } from './registerVaultToolRoutes';

let vault: TestVault;
let server: FastifyInstance;

beforeAll(async () => {
    vault = await createTestVault({ 'Note.md': '# Note\n' });
    server = Fastify({
        loggerInstance: logger,
    });
    registerVaultToolRoutes(server, vault.config);
    await server.ready();
});

afterAll(async () => {
    await server.close();
    await vault.remove();
});

function callTool(tool: string, body: unknown) {
    return server.inject({
        method: 'POST',
        url: `/vault/${tool}`,
        payload: body as JsonObject,
    });
}

describe('vault tool routes', () => {
    it('returns the tool result with status ok', async () => {
        const response = await callTool('list', {});

        expect(response.statusCode).toBe(200);
        const jsonResult = response.json();

        expect(jsonResult).toMatchObject({
            status: 'ok',
            entries: [{ path: 'Note.md' }],
        });
    });

    it('maps an expected failure to its status, code and message', async () => {
        const response = await callTool('read', { paths: ['Missing.md'] });

        expect(response.statusCode).toBe(200);
        const jsonResult = response.json();

        expect(jsonResult).toMatchObject({
            operation: { state: 'failed' },
            status: 'error',
            code: 'not_found',
            message: 'File does not exist',
        });
    });

    it('answers an unknown tool with 404, also for names inherited from Object', async () => {
        for (const tool of [
            'permanent_delete',
            'constructor',
        ]) {
            const response = await callTool(tool, {});

            expect(response.statusCode).toBe(404);
            const jsonResult = response.json();

            expect(jsonResult).toMatchObject({ code: 'unknown_tool' });
        }
    });
});

it('serves private resource bytes', async () => {
    const result = await downloadTool(vault.config, { path: 'Note.md' });
    const payload = { uri: result.resource.uri };
    const response = await server.inject({
        method: 'POST',
        url: '/vault-file-resource',
        payload,
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<{ contents: { blob: string }[] }>();

    const string = Buffer.from(body.contents[0]?.blob ?? '', 'base64').toString('utf8');

    expect(string).toBe('# Note\n');
});

it('transfers a resource larger than the managed result quota without pagination', async () => {
    const text = 'x'.repeat(800_000);

    const largePath = vault.path('large.csv');

    await writeFile(largePath, text);
    const download = await downloadTool(vault.config, { path: 'large.csv' });
    const response = await server.inject({
        method: 'POST',
        url: '/vault-file-resource',
        payload: { uri: download.resource.uri },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<{ contents: { blob: string }[] }>();

    const string = Buffer.from(body.contents[0]?.blob ?? '', 'base64').toString('utf8');

    expect(string).toBe(text);
});

it('refuses concurrent resource transfers and admits the next one after completion', async () => {
    const download = await downloadTool(vault.config, { path: 'Note.md' });
    const original = downloadModule.readVaultFileResource;
    let unblock!: () => void;
    let entered!: () => void;
    const waiting = new Promise<void>((resolve) => {
        unblock = resolve;
    });
    const started = new Promise<void>((resolve) => {
        entered = resolve;
    });
    const spy = vi.spyOn(downloadModule, 'readVaultFileResource').mockImplementationOnce(async (...args) => {
        entered();
        await waiting;

        return original(...args);
    });
    const options = {
        method: 'POST' as const,
        url: '/vault-file-resource',
        payload: { uri: download.resource.uri },
    };
    const first = server.inject(options).then((response) => response);

    try {
        await started;
        const busy = await server.inject(options);

        expect(busy.statusCode).toBe(429);
        expect(busy.headers['retry-after']).toBe('1');
        unblock();
        expect((await first).statusCode).toBe(200);
        expect((await server.inject(options)).statusCode).toBe(200);
    } finally {
        unblock();
        await first;
        spy.mockRestore();
    }
});

it('delivers managed chunks with exact bytes and rejects stale versions', async () => {
    const bytes = Buffer.from('\ufeffcategory,amount\r\n"food, drinks",12.50\r\n');

    const transactionsPath = vault.path('transactions.csv');

    await writeFile(transactionsPath, bytes);
    const metadataResponse = await callTool('download', { path: 'transactions.csv' });
    const metadata = metadataResponse.json<{ hash: string; chunkCount: number }>();
    const args = {
        path: 'transactions.csv',
        expectedHash: metadata.hash,
        chunkIndex: 0,
    };

    expect(metadata.chunkCount).toBe(1);
    const response = await callTool('download_chunk', args);
    const chunk = response.json<{ data: string }>();

    const jsonResult2 = response.json();

    expect(jsonResult2).toMatchObject({
        status: 'ok',
        operation: {
            tool: 'download_chunk',
            state: 'completed',
        },
        isLast: true,
    });
    const buffer = Buffer.from(chunk.data, 'base64');

    expect(buffer).toEqual(bytes);

    await writeFile(transactionsPath, 'changed');
    const jsonResult = (await callTool('download_chunk', args)).json();

    expect(jsonResult).toMatchObject({
        status: 'error',
        code: 'conflict',
    });
});
