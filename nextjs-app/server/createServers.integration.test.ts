import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { createLogger } from 'senaev-utils/src/utils/createLogger';
import { Signal } from 'senaev-utils/src/utils/Signal/Signal';
import { createMtlsClient, type MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import {
    N8N, TRAEFIK, VMAGENT,
} from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';
import {
    createTestCa, issueTestCertificate, type TestCa,
} from 'senaev-utils/src/utils/mtls/testPki';
import { parseTlsCredentials } from 'senaev-utils/src/utils/mtls/tlsCredentials';
import {
    afterAll, beforeAll, describe, expect, it,
} from 'vitest';

import { createServers } from './createServers';

/** Stands in for Next: answers with what reached it, the raw body included. */
async function echoHandler(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const chunks: Buffer[] = [];

    for await (const chunk of request) {
        chunks.push(chunk as Buffer);
    }

    const body = Buffer.concat(chunks).toString('utf8');
    const echo = JSON.stringify({
        method: request.method,
        url: request.url,
        contentType: request.headers['content-type'],
        body,
    });

    response.setHeader('content-type', 'application/json');
    response.end(echo);
}

let servers: Awaited<ReturnType<typeof createServers>>;
let healthOrigin: string;
let traefikClient: MtlsClient;
let vmagentClient: MtlsClient;
let otherServiceClient: MtlsClient;

async function createClient(ca: TestCa, origin: string, dnsName: string): Promise<MtlsClient> {
    const files = await issueTestCertificate({
        ca,
        dnsName,
        usage: 'client',
    });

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
    const logger = createLogger({ name: 'nextjs-app-test' });

    logger.level = 'silent';

    servers = await createServers({
        handle: echoHandler,
        credentials: new Signal(parseTlsCredentials(serverFiles)),
        logger,
    });
    await servers.mtlsServer.listen({
        port: 0,
        host: '127.0.0.1',
    });
    await servers.healthServer.listen({
        port: 0,
        host: '127.0.0.1',
    });

    const { port: mtlsPort } = servers.mtlsServer.server.address() as AddressInfo;
    const { port: healthPort } = servers.healthServer.server.address() as AddressInfo;
    const origin = `https://localhost:${mtlsPort}`;

    healthOrigin = `http://127.0.0.1:${healthPort}`;
    traefikClient = await createClient(ca, origin, TRAEFIK);
    vmagentClient = await createClient(ca, origin, VMAGENT);
    otherServiceClient = await createClient(ca, origin, N8N);
});

afterAll(async () => {
    await Promise.all([
        traefikClient.close(),
        vmagentClient.close(),
        otherServiceClient.close(),
        servers.mtlsServer.close(),
        servers.healthServer.close(),
    ]);
});

describe('mTLS server', () => {
    it.each([
        '/',
        '/notes/abc?x=1',
        '/_next/static/chunk.js',
    ])('passes Traefik through to Next: %s', async (path) => {
        const response = await traefikClient.fetch(path);
        const echo = await response.json();

        expect(response.status).toBe(200);
        expect(echo).toMatchObject({
            method: 'GET',
            url: path,
        });
    });

    it('passes the request body to Next untouched, whatever its type', async () => {
        const response = await traefikClient.fetch('/api/ads/prebid/page', {
            method: 'POST',
            headers: { 'content-type': 'text/plain;charset=UTF-8' },
            body: '{"bids":[1]}',
        });
        const echo = await response.json();

        expect(echo).toEqual({
            method: 'POST',
            url: '/api/ads/prebid/page',
            contentType: 'text/plain;charset=UTF-8',
            body: '{"bids":[1]}',
        });
    });

    it('serves /api/metrics to vmagent', async () => {
        const response = await vmagentClient.fetch('/api/metrics');
        const echo = await response.json();

        expect(response.status).toBe(200);
        expect(echo).toMatchObject({ url: '/api/metrics' });
    });

    it('does not serve /api/metrics to Traefik, so the metrics are not public', async () => {
        const response = await traefikClient.fetch('/api/metrics');

        expect(response.status).toBe(403);
    });

    it('does not serve the site to vmagent', async () => {
        const response = await vmagentClient.fetch('/');

        expect(response.status).toBe(403);
    });

    it('rejects another service of the same CA', async () => {
        const response = await otherServiceClient.fetch('/');

        expect(response.status).toBe(403);
    });
});

describe('health server', () => {
    it('serves /api/health without a certificate', async () => {
        const response = await fetch(`${healthOrigin}/api/health`);
        const echo = await response.json();

        expect(response.status).toBe(200);
        expect(echo).toMatchObject({ url: '/api/health' });
    });

    it.each([
        '/',
        '/api/metrics',
    ])('serves nothing else: %s', async (path) => {
        const response = await fetch(`${healthOrigin}${path}`);

        expect(response.status).toBe(404);
    });
});
