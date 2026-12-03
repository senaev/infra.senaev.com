import type { AddressInfo } from 'node:net';

import { Signal } from 'senaev-utils/src/utils/Signal/Signal';
import { createMtlsClient, type MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import {
    CONNECTION_CLOSED_BY_SERVER, createTestCa, fetchWithoutClientCertificate, issueTestCertificate, type TestCa,
} from 'senaev-utils/src/utils/mtls/testPki';
import { parseTlsCredentials } from 'senaev-utils/src/utils/mtls/tlsCredentials';
import {
    afterAll, beforeAll, describe, expect, it,
} from 'vitest';

import { CLUSTER_HELPER } from './callers';
import type { PromptResult } from './runPrompt';
import { createPromptApiMtlsServer } from './server';

const RESULT: PromptResult = {
    result: '{"items":["milk"]}',
    isError: false,
    durationMs: 1000,
    numTurns: 1,
    costUsd: 0.001,
};

let server: ReturnType<typeof createPromptApiMtlsServer>;
let origin: string;
let testCa: TestCa;
let allowedClient: MtlsClient;
let otherServiceClient: MtlsClient;

async function createClient(ca: TestCa, dnsName: string): Promise<MtlsClient> {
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
    testCa = await createTestCa();

    const serverFiles = await issueTestCertificate({
        ca: testCa,
        dnsName: 'localhost',
        usage: 'server',
    });

    server = createPromptApiMtlsServer(new Signal(parseTlsCredentials(serverFiles)), {
        runPrompt: () => Promise.resolve(RESULT),
        lock: { running: false },
        maxTimeoutMs: 60_000,
    });
    await server.listen({
        port: 0,
        host: '127.0.0.1',
    });
    origin = `https://localhost:${(server.server.address() as AddressInfo).port}`;
    allowedClient = await createClient(testCa, CLUSTER_HELPER);
    otherServiceClient = await createClient(testCa, 'vpn-subscription.test.svc.cluster.local');
});

afterAll(async () => {
    await Promise.all([
        allowedClient.close(),
        otherServiceClient.close(),
        server.close(),
    ]);
});

const RUN_REQUEST: RequestInit = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
        prompt: 'Buy milk',
        model: 'haiku',
    }),
};

describe('prompt API behind mTLS', () => {
    it('runs a prompt for cluster-helper', async () => {
        const response = await allowedClient.fetch('/run', RUN_REQUEST);

        expect(response.status).toBe(200);
        const body = await response.json();

        expect(body).toMatchObject({
            status: 'ok',
            result: RESULT.result,
        });
    });

    it('refuses another service with a valid certificate, also on an unknown path', async () => {
        expect((await otherServiceClient.fetch('/run', RUN_REQUEST)).status).toBe(403);
        expect((await otherServiceClient.fetch('/no-such-route')).status).toBe(403);
    });

    it('refuses a caller without a certificate at the handshake', async () => {
        const fetchResult = fetchWithoutClientCertificate(`${origin}/run`, testCa, RUN_REQUEST);

        await expect(fetchResult).rejects.toMatchObject({ cause: { code: CONNECTION_CLOSED_BY_SERVER } });
    });
});
