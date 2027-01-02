import type { AddressInfo } from 'node:net';

import Fastify from 'fastify';
import pino from 'pino';
import {
    afterEach, describe, expect, it, vi,
} from 'vitest';

import { ValueSignal } from '../ValueSignal/ValueSignal';

import { createMtlsFastifyServer } from './createMtlsFastifyServer';
import { createMtlsClient, type MtlsClient } from './mtlsClient';
import type { FastifyRequestWithMtls } from './registerMtlsAuthentication';
import { createTestCa, issueTestCertificate } from './testPki';
import { parseTlsCredentials } from './tlsCredentials';

const CALLER_NAME = 'caller.test.svc.cluster.local';

const servers: ReturnType<typeof createMtlsFastifyServer>[] = [];
const clients: MtlsClient[] = [];

afterEach(async () => {
    vi.useRealTimers();
    const mappedItems = clients.splice(0).map((client) => client.close());

    await Promise.all(mappedItems);
    const mappedItems2 = servers.splice(0).map((server) => server.close());

    await Promise.all(mappedItems2);
});

async function issuePair(ca: Awaited<ReturnType<typeof createTestCa>>) {
    const serverCertificate = await issueTestCertificate({
        ca,
        dnsName: 'localhost',
        usage: 'server',
    });
    const server = parseTlsCredentials(serverCertificate);
    const clientCertificate = await issueTestCertificate({
        ca,
        dnsName: CALLER_NAME,
        usage: 'client',
    });
    const client = parseTlsCredentials(clientCertificate);

    return {
        server,
        client,
    };
}

describe('createMtlsFastifyServer', () => {
    it('gives the routes the caller of a valid certificate, and answers 401 once the certificate has expired on an open connection', async () => {
        const testCa = await createTestCa();
        const pair = await issuePair(testCa);
        const server = createMtlsFastifyServer({
            Fastify,
            logger: pino({ level: 'silent' }),
            credentials: new ValueSignal(pair.server),
            allowedCallers: [CALLER_NAME],
            logController: undefined,
        });

        servers.push(server);
        server.get('/', (request) => {
            const hasDnsNameResult = (request as FastifyRequestWithMtls).mtlsCaller?.hasDnsName(CALLER_NAME);

            return String(hasDnsNameResult);
        });
        await server.listen({
            port: 0,
            host: '127.0.0.1',
        });

        const origin = `https://localhost:${(server.server.address() as AddressInfo).port}`;
        const client = createMtlsClient({
            origin,
            credentials: new ValueSignal(pair.client),
            responseTimeoutMs: undefined,
        });

        clients.push(client);

        const valid = await client.fetch('/');

        expect(valid.status).toBe(200);
        const text = await valid.text();

        expect(text).toBe('true');

        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(pair.client.validTo.getTime() + 1000);

        const expired = await client.fetch('/');

        expect(expired.status).toBe(401);
        const body = await expired.json();

        expect(body).toMatchObject({ message: 'The client certificate is expired' });
    });

    it('serves a client with a certificate of the CA, and takes a renewal from the signal for new connections', async () => {
        const testCa = await createTestCa();
        const first = await issuePair(testCa);
        const testCa2 = await createTestCa('renewed-ca');
        const renewed = await issuePair(testCa2);
        const serverCredentials = new ValueSignal(first.server);
        const server = createMtlsFastifyServer({
            Fastify,
            logger: pino({ level: 'silent' }),
            credentials: serverCredentials,
            allowedCallers: [CALLER_NAME],
            logController: undefined,
        });

        servers.push(server);
        server.get('/', () => 'ok');
        await server.listen({
            port: 0,
            host: '127.0.0.1',
        });

        const origin = `https://localhost:${(server.server.address() as AddressInfo).port}`;
        const clientCredentials = new ValueSignal(first.client);
        const client = createMtlsClient({
            origin,
            credentials: clientCredentials,
            responseTimeoutMs: undefined,
        });

        clients.push(client);
        expect((await client.fetch('/')).status).toBe(200);

        serverCredentials.dispatch(renewed.server);
        clientCredentials.dispatch(renewed.client);

        expect((await client.fetch('/')).status).toBe(200);
    });
});
