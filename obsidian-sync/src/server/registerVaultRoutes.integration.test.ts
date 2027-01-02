import type { AddressInfo } from 'node:net';

import Fastify, { type FastifyInstance } from 'fastify';
import { ValueSignal } from 'senaev-utils/src/utils/ValueSignal/ValueSignal';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer';
import { createTestMtlsClient } from 'senaev-utils/src/utils/mtls/createTestMtlsClient.test-util';
import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import { createTestCa, issueTestCertificate } from 'senaev-utils/src/utils/mtls/testPki';
import { parseTlsCredentials } from 'senaev-utils/src/utils/mtls/tlsCredentials';
import {
    afterAll, beforeAll, describe, expect, it, vi,
} from 'vitest';
import {
    CLUSTER_HELPER, N8N, NEXTJS_APP, TRAEFIK, VMAGENT,
} from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';

import { OBSIDIAN_VAULT_PATH } from '../env';
import { logger } from '../logger';
import { ServerIndex } from '../vault-store/ServerIndex';
import { createSyncMetrics } from '../sync-server/syncMetrics';
import { createTestVaultStore } from '../vault-store/createTestVaultStore.test-util';

import { ALL_CALLERS } from './MTLS_CLIENTS';
import { registerVaultServerRoutes } from './registerVaultRoutes';

const PROTECTED_REQUESTS = [
    {
        method: 'POST',
        path: '/vault/list',
        reachedStatus: 200,
    },
    {
        method: 'POST',
        path: '/vault-file-resource',
        reachedStatus: 400,
    },
    {
        method: 'POST',
        path: '/reminders',
        reachedStatus: 400,
    },
    {
        method: 'POST',
        path: '/short_links',
        reachedStatus: 400,
    },
    {
        method: 'GET',
        path: '/short_links/abc',
        reachedStatus: 404,
    },
    {
        method: 'GET',
        path: '/milestones',
        reachedStatus: 200,
    },
    {
        method: 'GET',
        path: '/public-static/index.html',
        reachedStatus: 404,
    },
] as const;

const DIARY_REMINDER_PATH = '/diary-tracking-items/send';
const sendDiaryTrackingReminder = vi.fn().mockResolvedValue([
    'sent',
    'sent',
]);

let server: FastifyInstance;
let allowedClient: MtlsClient;
let n8nClient: MtlsClient;
let nextjsAppClient: MtlsClient;
let otherServiceClient: MtlsClient;
let vmagentClient: MtlsClient;
let traefikClient: MtlsClient;

const index = new ServerIndex(':memory:');

beforeAll(async () => {
    const ca = await createTestCa();
    const serverFiles = await issueTestCertificate({
        ca,
        dnsName: 'localhost',
        usage: 'server',
    });

    // Only the raw server type (HTTPS) differs from the plain instance; the routes do not use it.
    server = createMtlsFastifyServer({
        Fastify,
        logger,
        credentials: new ValueSignal(parseTlsCredentials(serverFiles)),
        allowedCallers: ALL_CALLERS,
        logController: undefined,
    }) as unknown as FastifyInstance;

    await registerVaultServerRoutes(server, {
        store: createTestVaultStore(OBSIDIAN_VAULT_PATH),
        index,
        syncMetrics: createSyncMetrics(),
        syncToken: 'secret',
        sendDiaryTrackingReminder,
    });
    await server.listen({
        port: 0,
        host: '127.0.0.1',
    });
    const { port } = server.server.address() as AddressInfo;
    const origin = `https://localhost:${port}`;

    allowedClient = await createTestMtlsClient({
        ca,
        origin,
        dnsName: CLUSTER_HELPER,
    });
    n8nClient = await createTestMtlsClient({
        ca,
        origin,
        dnsName: N8N,
    });
    nextjsAppClient = await createTestMtlsClient({
        ca,
        origin,
        dnsName: NEXTJS_APP,
    });
    otherServiceClient = await createTestMtlsClient({
        ca,
        origin,
        dnsName: 'nextjs-app.test.svc.cluster.local',
    });
    vmagentClient = await createTestMtlsClient({
        ca,
        origin,
        dnsName: VMAGENT,
    });
    traefikClient = await createTestMtlsClient({
        ca,
        origin,
        dnsName: TRAEFIK,
    });
});

afterAll(async () => {
    await Promise.all([
        allowedClient.close(),
        n8nClient.close(),
        otherServiceClient.close(),
        vmagentClient.close(),
        nextjsAppClient.close(),
        traefikClient.close(),
        server.close(),
    ]);
    index.close();
});

describe('sync routes on the same listener', () => {
    const path = '/obsidian-sync/changes?device=phone';
    const headers = { authorization: 'Bearer secret' };

    it('serve a device with the token through Traefik', async () => {
        const response = await traefikClient.fetch(path, { headers });

        expect(response.status).toBe(200);
    });

    it('refuse a device without the token', async () => {
        const response = await traefikClient.fetch(path);

        expect(response.status).toBe(401);
    });

    it('refuse the other services, also with the token', async () => {
        const responses = await Promise.all([
            allowedClient.fetch(path, { headers }),
            vmagentClient.fetch(path, { headers }),
            nextjsAppClient.fetch(path, { headers }),
            otherServiceClient.fetch(path, { headers }),
        ]);
        const statuses = responses.map((response) => response.status);

        expect(statuses).toEqual([
            403,
            403,
            403,
            403,
        ]);
    });

    it.each([
        ...PROTECTED_REQUESTS,
        {
            method: 'POST',
            path: DIARY_REMINDER_PATH,
        },
        {
            method: 'GET',
            path: '/metrics',
        },
        {
            method: 'GET',
            path: '/?note=anything',
        },
    ])('are the only ones for Traefik, also with the token: $method $path', async ({ method, path: otherPath }) => {
        const response = await traefikClient.fetch(otherPath, {
            method,
            headers,
        });

        expect(response.status).toBe(403);
    });
});

describe('protected vault routes', () => {
    it('serves the metrics to vmagent', async () => {
        const metrics = await vmagentClient.fetch('/metrics');
        const body = await metrics.text();

        expect(metrics.status).toBe(200);
        expect(body).toContain('obsidian_vault_files_total');
    });

    it.each(PROTECTED_REQUESTS)('do not let vmagent into the vault API: $method $path', async ({ method, path }) => {
        const response = await vmagentClient.fetch(path, { method });

        expect(response.status).toBe(403);
    });

    it('do not serve the metrics to the service of the vault API', async () => {
        const response = await allowedClient.fetch('/metrics');

        expect(response.status).toBe(403);
    });

    it('rejects metrics requests from an unlisted service', async () => {
        const response = await otherServiceClient.fetch('/metrics');

        expect(response.status).toBe(403);
    });

    // The requests carry no valid input, so the status is what the route itself answers to them.
    it.each(PROTECTED_REQUESTS)('let the allowed service through to the route: $method $path', async ({
        method, path, reachedStatus,
    }) => {
        const response = await allowedClient.fetch(path, { method });

        expect(response.status).toBe(reachedStatus);
    });

    it.each(PROTECTED_REQUESTS)('refuse another service with a valid certificate: $method $path', async ({ method, path }) => {
        const response = await otherServiceClient.fetch(path, { method });

        expect(response.status).toBe(403);
    });

    it('refuse an unknown path with 403, so the 404 handler is covered', async () => {
        const response = await otherServiceClient.fetch('/no-such-route');

        expect(response.status).toBe(403);
    });
});

describe('daily diary reminder', () => {
    it('sends one batch for n8n', async () => {
        const response = await n8nClient.fetch(DIARY_REMINDER_PATH, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ date: '2026-12-13' }),
        });

        expect(response.status).toBe(200);
        const result = await response.json() as unknown;

        expect(result).toEqual({
            status: 'ok',
            date: '2026-12-13',
            results: [
                'sent',
                'sent',
            ],
        });
        expect(sendDiaryTrackingReminder).toHaveBeenCalledExactlyOnceWith('2026-12-13');
    });

    it('rejects n8n requests without a date', async () => {
        const response = await n8nClient.fetch(DIARY_REMINDER_PATH, { method: 'POST' });

        expect(response.status).toBe(400);
    });

    it('refuses other clients', async () => {
        for (const client of [
            allowedClient,
            vmagentClient,
            nextjsAppClient,
            otherServiceClient,
        ]) {
            const response = await client.fetch(DIARY_REMINDER_PATH, { method: 'POST' });

            expect(response.status).toBe(403);
        }
    });
});

describe('published-file routes on the same listener', () => {
    it('serve published-file queries to nextjs-app', async () => {
        const response = await nextjsAppClient.fetch('/');
        const textResult = await response.text();

        expect(response.status).toBe(400);
        expect(textResult).toContain('Missing required query parameter');
    });

    it('do not serve the metrics to nextjs-app', async () => {
        const response = await nextjsAppClient.fetch('/metrics');

        expect(response.status).toBe(403);
    });

    it.each(PROTECTED_REQUESTS)('do not let nextjs-app into the protected route $method $path', async ({ method, path }) => {
        const response = await nextjsAppClient.fetch(path, { method });

        expect(response.status).toBe(403);
    });

    it('refuse the published files to a service of the vault API', async () => {
        const response = await allowedClient.fetch('/?note=anything');

        expect(response.status).toBe(403);
    });

    it('refuse the published files to another service of the same CA', async () => {
        const response = await otherServiceClient.fetch('/?note=anything');

        expect(response.status).toBe(403);
    });
});
