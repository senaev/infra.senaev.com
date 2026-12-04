import type { AddressInfo } from 'node:net';

import { Signal } from 'senaev-utils/src/utils/Signal/Signal';
import { createTestMtlsClient } from 'senaev-utils/src/utils/mtls/createTestMtlsClient';
import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import { CLUSTER_HELPER, N8N } from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';
import {
    CONNECTION_CLOSED_BY_SERVER, createTestCa, fetchWithoutClientCertificate, issueTestCertificate, type TestCa,
} from 'senaev-utils/src/utils/mtls/testPki';
import { parseTlsCredentials } from 'senaev-utils/src/utils/mtls/tlsCredentials';
import {
    afterAll, beforeAll, describe, expect, it,
} from 'vitest';

import { logger } from './logger';
import { PromptResult } from './runPrompt';
import { createPromptApiMtlsServer } from './server';

const RESULT: PromptResult = {
    result: 'done',
    isError: false,
    durationMs: 1000,
    numTurns: 1,
    costUsd: 0.01,
};

let server: ReturnType<typeof createPromptApiMtlsServer>;
let origin: string;
let testCa: TestCa;
let n8nClient: MtlsClient;
let otherServiceClient: MtlsClient;

function runRequest(): RequestInit {
    return {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'x' }),
    };
}

beforeAll(async () => {
    logger.level = 'silent';
    testCa = await createTestCa();
    const serverFiles = await issueTestCertificate({
        ca: testCa,
        dnsName: 'localhost',
        usage: 'server',
    });

    server = createPromptApiMtlsServer(new Signal(parseTlsCredentials(serverFiles)), () => Promise.resolve(RESULT));
    await server.listen({
        port: 0,
        host: '127.0.0.1',
    });
    origin = `https://localhost:${(server.server.address() as AddressInfo).port}`;
    n8nClient = await createTestMtlsClient({
        ca: testCa,
        origin,
        dnsName: N8N,
    });
    otherServiceClient = await createTestMtlsClient({
        ca: testCa,
        origin,
        dnsName: CLUSTER_HELPER,
    });
});

afterAll(async () => {
    await Promise.all([
        n8nClient.close(),
        otherServiceClient.close(),
        server.close(),
    ]);
});

describe('createPromptApiMtlsServer', () => {
    it('runs a prompt for n8n', async () => {
        const requestInit = runRequest();
        const response = await n8nClient.fetch('/run', requestInit);

        expect(response.status).toBe(200);
    });

    it('refuses another service with a valid certificate', async () => {
        const requestInit = runRequest();

        expect((await otherServiceClient.fetch('/run', requestInit)).status).toBe(403);
    });

    it('refuses a caller without a certificate at the handshake', async () => {
        const requestInit = runRequest();
        const request = fetchWithoutClientCertificate(`${origin}/run`, testCa, requestInit);

        await expect(request).rejects.toMatchObject({ cause: { code: CONNECTION_CLOSED_BY_SERVER } });
    });
});
