import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';

import { Agent, fetch as undiciFetch } from 'undici';
import {
    afterEach, describe, expect, it,
} from 'vitest';

import { ValueSignal } from '../ValueSignal/ValueSignal';

import { createMtlsClient, type MtlsClient } from './mtlsClient';
import { authenticateMtlsCaller, createMtlsServerOptions } from './mtlsServer';
import {
    createTestCa, issueTestCertificate, renewTestCa,
} from './testPki';
import {
    createSecureContextOptions, parseTlsCredentials, type TlsCredentials, type TlsFiles,
} from './tlsCredentials';

const CALLER_NAME = 'cluster-helper.test.svc.cluster.local';
const HOUR_MS = 3_600_000;

const servers: Server[] = [];
const clients: MtlsClient[] = [];

afterEach(async () => {
    const mappedItems = clients.splice(0).map((client) => client.close());

    await Promise.all(mappedItems);
    const mappedItems2 = servers.splice(0).map((server) => new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
    }));

    await Promise.all(mappedItems2);
});

async function startServer(files: TlsFiles, now: () => Date = () => new Date()): Promise<{ server: Server; origin: string }> {
    const parsedTlsCredentials = parseTlsCredentials(files);
    const mtlsServerOptions = createMtlsServerOptions(parsedTlsCredentials);
    const server = createServer(mtlsServerOptions, (request, response) => {
        const nowResult = now();
        const authentication = authenticateMtlsCaller(request.socket, nowResult);

        if (!authentication.ok) {
            response.statusCode = 401;
            response.end(authentication.reason);

            return;
        }

        response.statusCode = authentication.caller.hasDnsName(CALLER_NAME) ? 200 : 403;
        response.end(response.statusCode === 200 ? 'ok' : 'forbidden');
    });

    servers.push(server);
    await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', resolve);
    });

    return {
        server,
        origin: `https://localhost:${(server.address() as AddressInfo).port}`,
    };
}

// Not parseTlsCredentials: some cases need credentials that do not fit together.
function toCredentials(files: TlsFiles): TlsCredentials {
    return {
        ...files,
        validFrom: new Date(Date.now() - HOUR_MS),
        validTo: new Date(Date.now() + HOUR_MS),
    };
}

function startClient(origin: string, files: TlsFiles): MtlsClient {
    const client = createMtlsClient({
        origin,
        credentials: new ValueSignal(toCredentials(files)),
        responseTimeoutMs: undefined,
    });

    clients.push(client);

    return client;
}

async function createPki() {
    const ca = await createTestCa();

    return {
        ca,
        server: await issueTestCertificate({
            ca,
            dnsName: 'localhost',
            usage: 'server',
        }),
        client: await issueTestCertificate({
            ca,
            dnsName: CALLER_NAME,
            usage: 'client',
        }),
    };
}

describe('mTLS between a client and a server', () => {
    it('sends the path and query to the configured origin', async () => {
        const pki = await createPki();
        const { origin, server } = await startServer(pki.server);
        const requests: (string | undefined)[] = [];

        server.on('request', (request) => {
            requests.push(request.url);
        });

        const response = await startClient(origin, pki.client).fetch('/status?ready=true');

        expect(response.status).toBe(200);
        const text = await response.text();

        expect(text).toBe('ok');
        expect(requests).toEqual(['/status?ready=true']);
    });

    it('refuses a client without a certificate', async () => {
        const pki = await createPki();
        const { origin } = await startServer(pki.server);
        const agent = new Agent({ connect: { ca: pki.ca.certificatePem } });

        const undiciFetchResult = undiciFetch(`${origin}/`, { dispatcher: agent });

        await expect(undiciFetchResult).rejects.toThrow();
        await agent.close();
    });

    it('refuses a client certificate of another CA', async () => {
        const pki = await createPki();
        const otherCa = await createTestCa('other-ca');
        const stranger = await issueTestCertificate({
            ca: otherCa,
            dnsName: CALLER_NAME,
            usage: 'client',
        });
        const { origin } = await startServer(pki.server);

        const response = startClient(origin, {
            ...stranger,
            ca: pki.ca.certificatePem,
        }).fetch('/');

        await expect(response).rejects.toThrow();
    });

    it('refuses a valid certificate that is only for servers', async () => {
        const pki = await createPki();
        const serverOnly = await issueTestCertificate({
            ca: pki.ca,
            dnsName: CALLER_NAME,
            usage: 'server',
        });
        const { origin } = await startServer(pki.server);

        const response = startClient(origin, serverOnly).fetch('/');

        await expect(response).rejects.toThrow();
    });

    // A service that serves the mTLS port needs `server auth` in its Certificate, not only `client auth`.
    it('refuses a server certificate that is only for clients', async () => {
        const pki = await createPki();
        const clientOnly = await issueTestCertificate({
            ca: pki.ca,
            dnsName: 'localhost',
            usage: 'client',
        });
        const { origin } = await startServer(clientOnly);

        const response = startClient(origin, pki.client).fetch('/');

        await expect(response).rejects.toMatchObject({ cause: { code: 'INVALID_PURPOSE' } });
    });

    it('denies another service of the same CA, after the handshake', async () => {
        const pki = await createPki();
        const other = await issueTestCertificate({
            ca: pki.ca,
            dnsName: 'other-service.test.svc.cluster.local',
            usage: 'client',
        });
        const { origin } = await startServer(pki.server);
        const response = await startClient(origin, other).fetch('/');

        expect(response.status).toBe(403);
        const text = await response.text();

        expect(text).toBe('forbidden');
    });

    it.each([
        [
            'a wildcard name that covers the caller',
            {
                dnsName: '*.test.svc.cluster.local',
                withoutSubjectAltName: false,
            },
        ],
        [
            'the caller name only in the subject CN, without a SAN',
            {
                dnsName: CALLER_NAME,
                withoutSubjectAltName: true,
            },
        ],
    ])('denies a certificate of the CA with %s', async (_description, certificate) => {
        const pki = await createPki();
        const lookalike = await issueTestCertificate({
            ca: pki.ca,
            usage: 'client',
            ...certificate,
        });
        const { origin } = await startServer(pki.server);
        const response = await startClient(origin, lookalike).fetch('/');

        expect(response.status).toBe(403);
    });

    it('denies a client whose certificate expired on a connection that is still open', async () => {
        const pki = await createPki();
        let now = new Date();
        const { origin } = await startServer(pki.server, () => now);
        const client = startClient(origin, pki.client);

        expect((await client.fetch('/')).status).toBe(200);
        now = new Date(Date.now() + 48 * HOUR_MS);

        const response = await client.fetch('/');

        expect(response.status).toBe(401);
        const text = await response.text();

        expect(text).toBe('The client certificate is expired');
    });

    it('refuses a server certificate for another host name', async () => {
        const pki = await createPki();
        const wrongHost = await issueTestCertificate({
            ca: pki.ca,
            dnsName: 'obsidian-sync.test.svc.cluster.local',
            usage: 'server',
        });
        const { origin } = await startServer(wrongHost);

        const response = startClient(origin, pki.client).fetch('/');

        await expect(response).rejects.toThrow();
    });

    it('keeps trusting leaves across a CA renewal that keeps the CA key, in both directions', async () => {
        const pki = await createPki();
        const renewedCa = await renewTestCa(pki.ca, { validTo: new Date(Date.now() + 100 * HOUR_MS) });
        const renewedServer = await issueTestCertificate({
            ca: renewedCa,
            dnsName: 'localhost',
            usage: 'server',
        });
        const renewedClient = await issueTestCertificate({
            ca: renewedCa,
            dnsName: CALLER_NAME,
            usage: 'client',
        });
        const oldServerNewClient = await startServer(pki.server);
        const newServerOldClient = await startServer({
            ...renewedServer,
            ca: renewedCa.certificatePem,
        });

        expect((await startClient(oldServerNewClient.origin, {
            ...renewedClient,
            ca: renewedCa.certificatePem,
        }).fetch('/')).status).toBe(200);
        expect((await startClient(newServerOldClient.origin, pki.client).fetch('/')).status).toBe(200);
    });

    it('refuses a server certificate of another CA', async () => {
        const pki = await createPki();
        const otherCa = await createTestCa('other-ca');
        const impostor = await issueTestCertificate({
            ca: otherCa,
            dnsName: 'localhost',
            usage: 'server',
        });
        const { origin } = await startServer(impostor);

        const response = startClient(origin, pki.client).fetch('/');

        await expect(response).rejects.toThrow();
    });

    it('rejects fetch inputs that are not rooted paths', async () => {
        const pki = await createPki();
        const { origin } = await startServer(pki.server);
        const client = startClient(origin, pki.client);

        for (const input of [
            `${origin}/status`,
            'status',
            '//localhost:1/',
            '/\\localhost:1/',
        ]) {
            const response = client.fetch(input);

            await expect(response).rejects.toThrow('Pass a path starting with a single slash');
        }
    });

    it('does not follow a redirect, also to a server that would accept the certificate', async () => {
        const pki = await createPki();
        const redirecting = await startServer(pki.server);
        const target = await startServer(pki.server);
        const requestsToTarget: string[] = [];

        target.server.on('request', (request) => {
            requestsToTarget.push(request.url ?? '');
        });
        redirecting.server.removeAllListeners('request');
        redirecting.server.on('request', (_request, response) => {
            response.statusCode = 302;
            response.setHeader('location', `${target.origin}/`);
            response.end();
        });

        const response = startClient(redirecting.origin, pki.client).fetch('/', { redirect: 'follow' });

        await expect(response).rejects.toThrow();
        expect(requestsToTarget).toEqual([]);
    });

    it('uses renewed certificates for new connections without a restart', async () => {
        const pki = await createPki();
        const { server, origin } = await startServer(pki.server);
        const clientCredentials = new ValueSignal(toCredentials(pki.client));
        const client = createMtlsClient({
            origin,
            credentials: clientCredentials,
            responseTimeoutMs: undefined,
        });

        clients.push(client);
        expect((await client.fetch('/')).status).toBe(200);

        const renewedCa = await createTestCa('renewed-ca');
        const renewedServer = await issueTestCertificate({
            ca: renewedCa,
            dnsName: 'localhost',
            usage: 'server',
        });
        const renewedClient = await issueTestCertificate({
            ca: renewedCa,
            dnsName: CALLER_NAME,
            usage: 'client',
        });

        const response = startClient(origin, renewedClient).fetch('/');

        await expect(response).rejects.toThrow();

        const secureContextOptions = createSecureContextOptions(renewedServer);

        server.setSecureContext(secureContextOptions);
        const toCredentialsResult = toCredentials(renewedClient);

        clientCredentials.dispatch(toCredentialsResult);

        expect((await client.fetch('/')).status).toBe(200);
    });
});
