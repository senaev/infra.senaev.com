import Fastify, { type FastifyInstance } from 'fastify';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { checkDisk } from '../sync-server/checkDisk';
import { ServerIndex } from '../sync-server/ServerIndex';
import { VaultStore } from '../vault-store/VaultStore';
import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';

import { registerSyncFileRoute } from './registerSyncFileRoute';

const mocks = vi.hoisted(() => {
    return {
        info: vi.fn(),
        warn: vi.fn(),
    };
});

vi.mock('../logger', () => {
    return { logger: mocks };
});

const NOT_SYNCED_PATH = '.obsidian/workspace.json';

describe('GET /obsidian-sync/files', () => {
    let vault: TestVault;
    let index: ServerIndex;
    let server: FastifyInstance;

    function get(query: Record<string, string>) {
        return server.inject({
            method: 'GET',
            url: '/obsidian-sync/files',
            query,
        });
    }

    beforeEach(async () => {
        vault = await createTestVault({
            'папка/note & 1.md': 'text',
            [NOT_SYNCED_PATH]: '{}',
        });
        index = new ServerIndex(':memory:');

        const files = new VaultStore({
            root: vault.root,
            index,
        }).createFileManagerForSource('sync');

        await checkDisk({
            type: 'full',
            index,
            files,
            execution: createCommandExecution(),
        });
        server = Fastify();
        registerSyncFileRoute(server, {
            index,
            files,
        });
        mocks.info.mockClear();
        mocks.warn.mockClear();
    });

    afterEach(async () => {
        await server.close();
        index.close();
        await vault.remove();
    });

    it('sends the file at the path, and logs the device and the file', async () => {
        const path = 'папка/note & 1.md';
        const response = await get({
            device: 'phone',
            path,
        });
        const row = index.getRow(path);

        expect(response.statusCode).toBe(200);
        expect(response.body).toBe('text');
        expect(mocks.info).toHaveBeenCalledWith({
            device: 'phone',
            ...row,
        }, '⬇️ Downloaded by a device');
    });

    it.each([
        {
            name: 'an unknown file',
            path: 'unknown.md',
        },
        {
            name: 'a folder',
            path: 'папка',
        },
        {
            name: 'a file that is not synced',
            path: NOT_SYNCED_PATH,
        },
        {
            name: 'a path outside the vault',
            path: '../secret.md',
        },
    ])('answers 404 for $name', async ({ path }) => {
        const response = await get({
            device: 'phone',
            path,
        });

        expect(response.statusCode).toBe(404);
        expect(mocks.info).not.toHaveBeenCalled();
        expect(mocks.warn).toHaveBeenCalledOnce();
    });

    it('answers 404 for a file that is gone from the disk', async () => {
        index.saveChanges([
            {
                path: 'gone.md',
                entry: {
                    type: 'file',
                    hash: hashContent('gone'),
                    size: 4,
                    createdAt: 1,
                    modifiedAt: 1,
                },
            },
        ]);

        const response = await get({
            device: 'phone',
            path: 'gone.md',
        });

        expect(response.statusCode).toBe(404);
    });

    it.each([
        { path: 'gone.md' },
        { device: 'phone' },
    ])('refuses a request with only %o', async (query) => {
        const response = await get(query);

        expect(response.statusCode).toBe(400);
    });
});
