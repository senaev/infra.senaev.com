import {
    afterEach, expect, it, vi,
} from 'vitest';

import { createTestVaultStore } from '../../vault-store/createTestVaultStore.test-util';
import { transactionsDatabase } from '../sqlite/test-utils/transactionsDatabase.test-util';
import { createVaultToolsConfig } from '../vaultToolsConfig';

import { sqliteQueryTool } from './sqliteQueryTool';

const { read, query } = vi.hoisted(() => {
    return {
        read: vi.fn(),
        query: vi.fn(),
    };
});

vi.mock('../access/readDownloadBytes', () => {
    return { readDownloadFile: read };
});
vi.mock('../sqlite/runSqliteQuery', () => {
    return { runSqliteQuery: query };
});
const fileManager = createTestVaultStore('/vault').createFileManagerForSource('mcp');
const config = createVaultToolsConfig(fileManager);
const request = {
    path: 'a.sqlite',
    sql: 'SELECT id FROM transactions',
};
const bytes = transactionsDatabase('');
const snapshot = {
    bytes,
    size: bytes.byteLength,
    hash: 'a'.repeat(64),
};
const answer = {
    rows: [[1]],
    database: null,
};

afterEach(() => {
    vi.resetAllMocks();
});

it('runs one query at a time, from reading the file on, and accepts the next one after it', async () => {
    let release!: (value: typeof snapshot) => void;

    read.mockReturnValueOnce(new Promise((resolve) => {
        release = resolve;
    })).mockResolvedValue(snapshot);
    query.mockResolvedValue(answer);
    const first = sqliteQueryTool(config, request);
    const second = sqliteQueryTool(config, request);

    await expect(second).rejects.toMatchObject({
        code: 'conflict',
        details: { reason: 'sqlite_query_capacity' },
    });
    release(snapshot);
    expect((await first).rows).toEqual([[1]]);
    expect((await sqliteQueryTool(config, request)).rows).toEqual([[1]]);
});

it('accepts the next query after a read or query error', async () => {
    read.mockRejectedValueOnce(new Error('read failed')).mockResolvedValue(snapshot);
    query.mockRejectedValueOnce(new Error('query failed')).mockResolvedValue(answer);
    const failedRead = sqliteQueryTool(config, request);

    await expect(failedRead).rejects.toThrow('read failed');
    const failedQuery = sqliteQueryTool(config, request);

    await expect(failedQuery).rejects.toThrow('query failed');
    expect((await sqliteQueryTool(config, request)).rows).toEqual([[1]]);
});
