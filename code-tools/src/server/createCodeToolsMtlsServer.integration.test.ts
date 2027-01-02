import type { AddressInfo } from 'node:net';

import { ValueSignal } from 'senaev-utils/src/utils/ValueSignal/ValueSignal';
import { createMtlsClient, type MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import {
    CONNECTION_CLOSED_BY_SERVER, createTestCa, fetchWithoutClientCertificate, issueTestCertificate, type TestCa,
} from 'senaev-utils/src/utils/mtls/testPki';
import { parseTlsCredentials, type TlsFiles } from 'senaev-utils/src/utils/mtls/tlsCredentials';
import {
    afterAll, beforeAll, describe, expect, it,
} from 'vitest';
import { CLUSTER_HELPER } from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';

import { createTestRepositories, type TestRepositories } from '../tools/createTestRepositories.test-util';

import { BODY_LIMIT_BYTES, createCodeToolsMtlsServer } from './createCodeToolsMtlsServer';

let repos: TestRepositories;
let server: ReturnType<typeof createCodeToolsMtlsServer>;
let origin: string;
let testCa: TestCa;
let allowedClient: MtlsClient;
let otherServiceClient: MtlsClient;

function createClient(files: TlsFiles): MtlsClient {
    return createMtlsClient({
        origin,
        credentials: new ValueSignal(parseTlsCredentials(files)),
        responseTimeoutMs: undefined,
    });
}

beforeAll(async () => {
    repos = await createTestRepositories({ demo: { 'README.md': 'hello\n' } });

    const ca = await createTestCa();

    testCa = ca;

    const serverFiles = await issueTestCertificate({
        ca,
        dnsName: 'localhost',
        usage: 'server',
    });

    server = createCodeToolsMtlsServer(new ValueSignal(parseTlsCredentials(serverFiles)), repos.config);
    await server.listen({
        port: 0,
        host: '127.0.0.1',
    });
    origin = `https://localhost:${(server.server.address() as AddressInfo).port}`;
    const issueTestCertificateResult = await issueTestCertificate({
        ca,
        dnsName: CLUSTER_HELPER,
        usage: 'client',
    });

    allowedClient = createClient(issueTestCertificateResult);
    const issueTestCertificateResult2 = await issueTestCertificate({
        ca,
        dnsName: 'vpn-subscription.test.svc.cluster.local',
        usage: 'client',
    });

    otherServiceClient = createClient(issueTestCertificateResult2);
});

afterAll(async () => {
    await Promise.all([
        allowedClient.close(),
        otherServiceClient.close(),
        server.close(),
    ]);
    await repos.remove();
});

function listRequest(): RequestInit {
    return {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folder: repos.root }),
    };
}

describe('protected code tools routes', () => {
    it('run a tool for cluster-helper', async () => {
        const listRequestResult = listRequest();
        const response = await allowedClient.fetch('/code/list', listRequestResult);

        expect(response.status).toBe(200);
        const body = await response.json();

        expect(body).toMatchObject({ status: 'ok' });
    });

    it('refuse another service with a valid certificate, also on an unknown path', async () => {
        const listRequestResult = listRequest();

        expect((await otherServiceClient.fetch('/code/list', listRequestResult)).status).toBe(403);
        expect((await otherServiceClient.fetch('/no-such-route')).status).toBe(403);
    });

    it('accept a body over the default Fastify limit of 1 MiB', async () => {
        const response = await allowedClient.fetch('/code/list', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                folder: repos.root,
                padding: 'a'.repeat(2 * 1024 * 1024),
            }),
        });

        expect(server.initialConfig.bodyLimit).toBe(BODY_LIMIT_BYTES);
        expect(response.status).not.toBe(413);
    });

    it('refuse a caller without a certificate at the handshake', async () => {
        const listRequestResult = listRequest();
        const fetchWithoutClientCertificateResult = fetchWithoutClientCertificate(`${origin}/code/list`, testCa, listRequestResult);

        await expect(fetchWithoutClientCertificateResult).rejects.toMatchObject({ cause: { code: CONNECTION_CLOSED_BY_SERVER } });
    });
});
