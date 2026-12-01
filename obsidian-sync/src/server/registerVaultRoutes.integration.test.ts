import type { AddressInfo } from 'node:net';

import Fastify, { type FastifyInstance } from 'fastify';
import { Signal } from 'senaev-utils/src/utils/Signal/Signal';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer';
import { createMtlsClient, type MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import { createTestCa, issueTestCertificate } from 'senaev-utils/src/utils/mtls/testPki';
import { parseTlsCredentials, type TlsFiles } from 'senaev-utils/src/utils/mtls/tlsCredentials';
import {
    afterAll, beforeAll, describe, expect, it,
} from 'vitest';

import { logger } from '../logger';

import {
    CLUSTER_HELPER, NEXTJS_APP, VMAGENT,
} from './callers';
import { createPublishedFilesServer } from './createPublishedFilesServer';
import { registerProtectedVaultRoutes } from './registerVaultRoutes';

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

let protectedServer: FastifyInstance;
let publishedFilesServer: FastifyInstance;
let allowedClient: MtlsClient;
let nextjsAppClient: MtlsClient;
let nextjsAppOnProtectedClient: MtlsClient;
let clusterHelperOnPublishedClient: MtlsClient;
let otherServiceClient: MtlsClient;
let vmagentClient: MtlsClient;

function originOf(server: FastifyInstance, protocol: string): string {
    return `${protocol}://localhost:${(server.server.address() as AddressInfo).port}`;
}

function createClient(origin: string, files: TlsFiles): MtlsClient {
    return createMtlsClient({
        origin,
        credentials: new Signal(parseTlsCredentials(files)),
    });
}

beforeAll(async () => {
    const ca = await createTestCa();
    const serverFiles = await issueTestCertificate({
        ca,
        dnsName: 'localhost',
        usage: 'server',
    });

    // Only the raw server type (HTTPS) differs from the plain instance; the routes do not use it.
    protectedServer = createMtlsFastifyServer({
        Fastify,
        logger,
        credentials: new Signal(parseTlsCredentials(serverFiles)),
    }) as unknown as FastifyInstance;
    registerProtectedVaultRoutes(protectedServer);
    publishedFilesServer = createPublishedFilesServer(new Signal(parseTlsCredentials(serverFiles)));
    await Promise.all([
        protectedServer.listen({
            port: 0,
            host: '127.0.0.1',
        }),
        publishedFilesServer.listen({
            port: 0,
            host: '127.0.0.1',
        }),
    ]);
    const protectedOrigin = originOf(protectedServer, 'https');
    const publishedFilesOrigin = originOf(publishedFilesServer, 'https');
    const issueTestCertificateResult = await issueTestCertificate({
        ca,
        dnsName: CLUSTER_HELPER,
        usage: 'client',
    });

    allowedClient = createClient(protectedOrigin, issueTestCertificateResult);
    clusterHelperOnPublishedClient = createClient(publishedFilesOrigin, issueTestCertificateResult);
    const nextjsAppFiles = await issueTestCertificate({
        ca,
        dnsName: NEXTJS_APP,
        usage: 'client',
    });

    nextjsAppClient = createClient(publishedFilesOrigin, nextjsAppFiles);
    nextjsAppOnProtectedClient = createClient(protectedOrigin, nextjsAppFiles);
    const issueTestCertificateResult2 = await issueTestCertificate({
        ca,
        dnsName: 'nextjs-app.test.svc.cluster.local',
        usage: 'client',
    });

    otherServiceClient = createClient(protectedOrigin, issueTestCertificateResult2);
    const vmagentFiles = await issueTestCertificate({
        ca,
        dnsName: VMAGENT,
        usage: 'client',
    });

    vmagentClient = createClient(protectedOrigin, vmagentFiles);
});

afterAll(async () => {
    await Promise.all([
        allowedClient.close(),
        otherServiceClient.close(),
        vmagentClient.close(),
        nextjsAppClient.close(),
        nextjsAppOnProtectedClient.close(),
        clusterHelperOnPublishedClient.close(),
        protectedServer.close(),
        publishedFilesServer.close(),
    ]);
});

describe('protected vault routes', () => {
    it('serves metrics and the vault API to vmagent on the same listener', async () => {
        const metrics = await vmagentClient.fetch('/metrics');
        const body = await metrics.text();
        const milestones = await vmagentClient.fetch('/milestones');

        expect(metrics.status).toBe(200);
        expect(body).toContain('obsidian_vault_scan_success');
        expect(milestones.status).toBe(200);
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

describe('published-file routes', () => {
    it('serve published-file queries to nextjs-app over mTLS', async () => {
        const response = await nextjsAppClient.fetch('/');
        const textResult = await response.text();

        expect(response.status).toBe(400);
        expect(textResult).toContain('Missing required query parameter');
    });

    it('do not serve the metrics to nextjs-app', async () => {
        const response = await nextjsAppClient.fetch('/metrics');

        // The catch-all of the published-file routes, which needs a ?note= or ?file=.
        expect(response.status).toBe(400);
    });

    it.each(PROTECTED_REQUESTS)('do not carry the protected route $method $path', async ({ method, path }) => {
        const response = await nextjsAppClient.fetch(path, { method });
        const textResult = await response.text();

        // A GET falls into the catch-all of the published-file routes, which needs a ?note= or ?file=.
        expect(response.status).toBe(method === 'GET' ? 400 : 404);
        expect(textResult).not.toContain('"status":"ok"');
    });

    it('refuse another service of the same CA', async () => {
        const response = await clusterHelperOnPublishedClient.fetch('/?note=anything');

        expect(response.status).toBe(403);
    });

    it('do not let nextjs-app into the protected server', async () => {
        const response = await nextjsAppOnProtectedClient.fetch('/milestones');

        expect(response.status).toBe(403);
    });
});
