import {
    afterEach, beforeEach, expect, it,
} from 'vitest';
import { completeOperation } from 'senaev-utils/src/operations/test-utils/completeOperation.test-util';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';
import Fastify, { type FastifyInstance } from 'fastify';

import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';
import { logger } from '../logger';

import { registerVaultToolRoutes } from './registerVaultToolRoutes';

let vault: TestVault;
let server: FastifyInstance;

beforeEach(async () => {
    vault = await createTestVault({});
    server = Fastify({ loggerInstance: logger });
    registerVaultToolRoutes(server, vault.config);
    await server.ready();
});

afterEach(async () => {
    await server.close();
    await vault.remove();
});

async function call(tool: string, payload: JsonObject) {
    const response = await server.inject({
        method: 'POST',
        url: `/vault/${tool}`,
        payload,
    });

    expect(response.statusCode).toBe(200);

    return response.json();
}

async function query(payload: JsonObject) {
    const started = await call('sqlite_query', {
        path: 'data.sqlite',
        ...payload,
    });

    return completeOperation(started, (args) => call('operation_result', args));
}

it('creates, changes and reads a database through managed HTTP operations, and refuses an old hash', async () => {
    const created = await query({
        expectedHash: null,
        sql: 'CREATE TABLE t(id TEXT, value TEXT)',
    });
    const inserted = await query({
        expectedHash: created.hash,
        sql: 'INSERT INTO t VALUES (?, ?)',
        params: [
            '001',
            'first',
        ],
    });

    expect(inserted).toMatchObject({
        status: 'ok',
        changes: 1,
        changed: true,
        hash: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(inserted.hash).not.toBe(created.hash);
    const read = await query({ sql: 'SELECT id, value FROM t' });

    expect(read).toMatchObject({
        status: 'ok',
        changed: false,
        hash: inserted.hash,
        rows: [
            [
                '001',
                'first',
            ],
        ],
    });
    const conflict = await query({
        expectedHash: created.hash,
        sql: 'DELETE FROM t',
    });

    expect(conflict).toMatchObject({
        status: 'error',
        code: 'conflict',
        details: { hash: inserted.hash },
    });
});
