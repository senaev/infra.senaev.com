import Fastify, { type FastifyInstance } from 'fastify';
import { createHttpSyncApi } from 'senaev-utils/src/obsidianSync/createHttpSyncApi';
import type { SyncApi } from 'senaev-utils/src/obsidianSync/SyncApi';
import { syncVault } from 'senaev-utils/src/obsidianSync/syncVault';
import { createMemorySyncClient } from 'senaev-utils/src/obsidianSync/test-utils/createMemorySyncClient.test-util';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { ServerIndex } from '../vault-store/ServerIndex';
import { createSyncMetrics, type SyncMetrics } from '../sync-server/syncMetrics';
import { VaultStore } from '../vault-store/VaultStore';
import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';

import { registerSyncRoutes } from './registerSyncRoutes';

vi.mock('../logger', () => {
    return {
        logger: {
            info: vi.fn(),
            warn: vi.fn(),
        },
    };
});

describe('The client and the server of the sync', () => {
    let vault: TestVault;
    let index: ServerIndex;
    let metrics: SyncMetrics;
    let server: FastifyInstance;

    function connect(device: string): SyncApi {
        return createHttpSyncApi({
            device,
            send: async ({
                method, url, content,
            }) => {
                const response = await server.inject({
                    method,
                    url,
                    headers: {
                        authorization: 'Bearer secret',
                        ...content && { 'content-type': 'application/octet-stream' },
                    },
                    ...content && { payload: Buffer.from(content) },
                });
                const body = new Uint8Array(response.rawPayload);

                return new Response(body, { status: response.statusCode });
            },
        });
    }

    beforeEach(async () => {
        vault = await createTestVault({});
        index = new ServerIndex(':memory:');
        metrics = createSyncMetrics();
        server = Fastify();
        registerSyncRoutes(server, {
            token: 'secret',
            index,
            files: new VaultStore({
                root: vault.root,
                index,
            }).createFileManagerForSource('sync'),
            metrics,
        });
        await server.ready();
    });

    afterEach(async () => {
        await server.close();
        index.close();
        await vault.remove();
    });

    it('gets the answer that a change is outdated', async () => {
        const api = connect('phone');
        const response = await api.write({
            path: 'folder',
            stateId: 'another state',
            replacedVersion: 0,
            change: { type: 'folder' },
        });

        expect(response).toEqual({ result: 'outdated' });
    });

    it('waits for the change of the other device', async () => {
        const phoneApi = connect('phone');
        const { lastChange } = await phoneApi.getChanges(null);
        const waiting = phoneApi.waitForNextChange(lastChange, new AbortController().signal);

        await connect('mac').write({
            path: 'folder',
            stateId: lastChange.stateId,
            replacedVersion: 0,
            change: { type: 'folder' },
        });

        await expect(waiting).resolves.toBeUndefined();
    });

    it('brings files, folders, deletions and a resolved conflict to the other device', async () => {
        const mac = createMemorySyncClient();
        const phone = createMemorySyncClient();
        const macApi = connect('mac');
        const phoneApi = connect('Телефон');

        mac.edit({
            path: 'Заметки/R&D + 100% #1?.md',
            text: 'one\n\ntwo\n\nthree\n',
            modifiedAt: 1000,
        });
        mac.edit({
            path: 'empty.md',
            text: '',
            modifiedAt: 1000,
        });
        mac.createFolder('Empty folder');
        await syncVault(mac.device, macApi);
        await syncVault(phone.device, phoneApi);

        const firstContents = phone.getContents();

        expect(firstContents).toEqual({
            Заметки: null,
            'Заметки/R&D + 100% #1?.md': 'one\n\ntwo\n\nthree\n',
            'empty.md': '',
            'Empty folder': null,
        });

        mac.remove('empty.md');
        mac.remove('Empty folder');
        mac.edit({
            path: 'Заметки/R&D + 100% #1?.md',
            text: 'one from the mac\n\ntwo\n\nthree\n',
            modifiedAt: 2000,
        });
        phone.edit({
            path: 'Заметки/R&D + 100% #1?.md',
            text: 'one\n\ntwo\n\nthree from the phone\n',
            modifiedAt: 3000,
        });
        await syncVault(mac.device, macApi);
        await syncVault(phone.device, phoneApi);
        await syncVault(mac.device, macApi);

        const macContents = mac.getContents();
        const phoneContents = phone.getContents();
        const renderedMetrics = await metrics.render();

        expect(macContents).toEqual({
            Заметки: null,
            'Заметки/R&D + 100% #1?.md': 'one from the mac\n\ntwo\n\nthree from the phone\n',
        });
        expect(phoneContents).toEqual(macContents);
        expect(renderedMetrics).toContain('obsidian_sync_conflicts_total{device="Телефон",type="merged_texts",kept_twice="false"} 1');
    });
});
