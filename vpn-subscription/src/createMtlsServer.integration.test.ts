import type { AddressInfo } from 'node:net';

import type { FastifyPluginAsync } from 'fastify';
import { Signal } from 'senaev-utils/src/utils/Signal/Signal.ts';
import { createTestMtlsClient } from 'senaev-utils/src/utils/mtls/createTestMtlsClient.ts';
import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient.ts';
import {
    CONNECTION_CLOSED_BY_SERVER, createTestCa, fetchWithoutClientCertificate, issueTestCertificate, type TestCa,
} from 'senaev-utils/src/utils/mtls/testPki.ts';
import { parseTlsCredentials } from 'senaev-utils/src/utils/mtls/tlsCredentials.ts';
import { CLUSTER_HELPER, TRAEFIK } from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS.ts';
import {
    afterAll, beforeAll, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createMtlsServer } from './createMtlsServer.ts';

const subscriptionRequest = vi.fn();

// Stands in for the subscription routes of index.ts: here only the allowlist matters.
const routes: FastifyPluginAsync = (scope) => {
    scope.get('/:secret', (_request, reply) => {
        subscriptionRequest();

        return reply.send('subscription');
    });

    return Promise.resolve();
};

let server: Awaited<ReturnType<typeof createMtlsServer>>;
let origin: string;
let testCa: TestCa;
let traefikClient: MtlsClient;
let otherServiceClient: MtlsClient;

function createCallerClient(dnsName: string): Promise<MtlsClient> {
    return createTestMtlsClient({
        ca: testCa,
        origin,
        dnsName,
    });
}

beforeAll(async () => {
    testCa = await createTestCa();

    const serverFiles = await issueTestCertificate({
        ca: testCa,
        dnsName: 'localhost',
        usage: 'server',
    });

    server = await createMtlsServer({
        credentials: new Signal(parseTlsCredentials(serverFiles)),
        routes,
    });
    await server.listen({
        port: 0,
        host: '127.0.0.1',
    });
    origin = `https://localhost:${(server.server.address() as AddressInfo).port}`;
    traefikClient = await createCallerClient(TRAEFIK);
    otherServiceClient = await createCallerClient(CLUSTER_HELPER);
});

beforeEach(() => {
    subscriptionRequest.mockReset();
});

afterAll(async () => {
    await Promise.all([
        traefikClient.close(),
        otherServiceClient.close(),
        server.close(),
    ]);
});

describe('the mTLS server of vpn-subscription', () => {
    it('serves the subscription to Traefik', async () => {
        const response = await traefikClient.fetch('/some-secret', { method: 'GET' });

        expect(response.status).toBe(200);
        const body = await response.text();

        expect(body).toBe('subscription');
        expect(subscriptionRequest).toHaveBeenCalledOnce();
    });

    it('refuses another service with a valid certificate', async () => {
        const response = await otherServiceClient.fetch('/some-secret', { method: 'GET' });

        expect(response.status).toBe(403);
        expect(subscriptionRequest).not.toHaveBeenCalled();
    });

    it('refuses a caller without a certificate at the handshake', async () => {
        const result = fetchWithoutClientCertificate(`${origin}/some-secret`, testCa, { method: 'GET' });

        await expect(result).rejects.toMatchObject({ cause: { code: CONNECTION_CLOSED_BY_SERVER } });
        expect(subscriptionRequest).not.toHaveBeenCalled();
    });
});
