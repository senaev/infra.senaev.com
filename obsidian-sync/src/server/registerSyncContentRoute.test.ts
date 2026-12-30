import { rm, writeFile } from 'node:fs/promises';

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

import { registerSyncContentRoute } from './registerSyncContentRoute';

const mocks = vi.hoisted(() => {
    return {
        info: vi.fn(),
        warn: vi.fn(),
    };
});

vi.mock('../logger', () => {
    return { logger: mocks };
});

const HASH = hashContent('text');

describe('GET /obsidian-sync/contents/:hash', () => {
    let vault: TestVault;
    let index: ServerIndex;
    let server: FastifyInstance;

    function get(hash: string, query: Record<string, string>) {
        return server.inject({
            method: 'GET',
            url: `/obsidian-sync/contents/${hash}`,
            query,
        });
    }

    beforeEach(async () => {
        vault = await createTestVault({ 'note.md': 'text' });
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
        registerSyncContentRoute(server, {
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

    it('sends the file with this hash, and logs the device and the file', async () => {
        const response = await get(HASH, { device: 'phone' });
        const row = index.getRow('note.md');

        expect(response.statusCode).toBe(200);
        expect(response.body).toBe('text');
        expect(mocks.info).toHaveBeenCalledWith({
            device: 'phone',
            ...row,
        }, '⬇️ Downloaded by a device');
    });

    it('never sends other contents than the asked ones', async () => {
        const notePath = vault.path('note.md');

        await writeFile(notePath, 'new!');

        const response = await get(HASH, { device: 'phone' });

        expect(response.statusCode).toBe(409);
        expect(mocks.info).not.toHaveBeenCalled();
        expect(mocks.warn).toHaveBeenCalledOnce();
    });

    it('answers 404 for a file that is gone from the disk', async () => {
        const notePath = vault.path('note.md');

        await rm(notePath);

        const response = await get(HASH, { device: 'phone' });

        expect(response.statusCode).toBe(404);
    });

    it('answers 404 for a hash that no file has', async () => {
        const otherHash = hashContent('other');
        const response = await get(otherHash, { device: 'phone' });

        expect(response.statusCode).toBe(404);
    });

    it('refuses a request without the name of the device', async () => {
        const response = await get(HASH, {});

        expect(response.statusCode).toBe(400);
    });
});
