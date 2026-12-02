import {
    mkdtemp, readFile, rm, writeFile,
} from 'node:fs/promises';
import { createServer, type Server } from 'node:https';
import {
    type AddressInfo, createServer as createTcpServer, type Socket,
} from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
    afterAll, beforeAll, describe, expect, it, vi,
} from 'vitest';

import {
    createTestCa, issueTestCertificate, type TestCa,
} from '../../../senaev-utils/src/utils/mtls/testPki';

import { createNotesRemoteFetch } from './notesRemoteFetch';

// Real TLS: the point is that the client presents the mounted certificate and follows a renewal.
let ca: TestCa;
let server: Server;
let directory: string;
/** The test server, in place of obsidian-sync. */
let origin: string;
/** Long enough for a loaded CI runner; the stall test passes its own short timeout. */
const INACTIVITY_TIMEOUT_MS = 10_000;
/** Ends the responses to `/slow`, which the server starts but holds open. */
const slowResponseEnds: Array<() => void> = [];

async function writeClientFiles(dnsName: string): Promise<void> {
    const files = await issueTestCertificate({
        ca,
        dnsName,
        usage: 'client',
    });

    const caPath = join(directory, 'ca.crt');
    const certPath = join(directory, 'tls.crt');
    const keyPath = join(directory, 'tls.key');

    await writeFile(caPath, files.ca);
    await writeFile(certPath, files.cert);
    await writeFile(keyPath, files.key);
}

beforeAll(async () => {
    ca = await createTestCa();
    const serverFiles = await issueTestCertificate({
        ca,
        dnsName: 'localhost',
        usage: 'server',
    });

    // Answers with the DNS name of the client certificate, so a test sees which one was sent.
    server = createServer({
        ca: serverFiles.ca,
        cert: serverFiles.cert,
        key: serverFiles.key,
        requestCert: true,
        rejectUnauthorized: true,
    }, (request, response) => {
        const peer = (request.socket as import('node:tls').TLSSocket).getPeerCertificate();

        response.writeHead(200, { 'content-type': 'text/markdown' });
        response.write(`${peer.subjectaltname ?? ''} `);

        // Starts the body and never sends more: a stalled upstream.
        if (request.url === '/stall') {
            return;
        }

        if (request.url === '/slow') {
            slowResponseEnds.push(() => response.end(request.url));

            return;
        }

        response.end(request.url ?? '');
    });
    await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', resolve);
    });
    const { port } = server.address() as AddressInfo;
    const temporaryDirectory = tmpdir();
    const directoryPrefix = join(temporaryDirectory, 'notes-remote-mtls-');

    origin = `https://localhost:${port}`;
    directory = await mkdtemp(directoryPrefix);
});

afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => {
        server.close(resolve);
    });
    await rm(directory, {
        recursive: true,
        force: true,
    });
});

describe('createNotesRemoteFetch', () => {
    it('sends the client certificate and returns the answer as a Response', async () => {
        await writeClientFiles('nextjs-app.senaev-com.svc.cluster.local');
        const fetchNotesRemote = createNotesRemoteFetch({
            origin,
            directory,
            inactivityTimeoutMs: INACTIVITY_TIMEOUT_MS,
        });

        const response = await fetchNotesRemote('/?note=hello');

        expect(response.status).toBe(200);
        const body = await response.text();
        const contentType = response.headers.get('content-type');

        expect(contentType).toBe('text/markdown');
        expect(body).toBe('DNS:nextjs-app.senaev-com.svc.cluster.local /?note=hello');
    });

    it('uses a renewed certificate on the next call', async () => {
        await writeClientFiles('first.test');
        const fetchNotesRemote = createNotesRemoteFetch({
            origin,
            directory,
            inactivityTimeoutMs: INACTIVITY_TIMEOUT_MS,
        });
        const first = await fetchNotesRemote('/');

        await writeClientFiles('renewed.test');
        const renewed = await fetchNotesRemote('/');

        const firstBody = await first.text();
        const renewedBody = await renewed.text();

        expect(firstBody).toContain('DNS:first.test');
        expect(renewedBody).toContain('DNS:renewed.test');
    });

    it('finishes a response in progress when the certificate is renewed', async () => {
        await writeClientFiles('first.test');
        const fetchNotesRemote = createNotesRemoteFetch({
            origin,
            directory,
            inactivityTimeoutMs: INACTIVITY_TIMEOUT_MS,
        });
        const slow = fetchNotesRemote('/slow');

        await vi.waitFor(() => {
            expect(slowResponseEnds).toHaveLength(1);
        });
        await writeClientFiles('renewed.test');
        const renewed = await fetchNotesRemote('/');

        slowResponseEnds[0]?.();
        const slowResponse = await slow;
        const slowBody = await slowResponse.text();
        const renewedBody = await renewed.text();

        expect(slowBody).toBe('DNS:first.test /slow');
        expect(renewedBody).toContain('DNS:renewed.test');
    });

    it('fails a response that stops sending data', async () => {
        await writeClientFiles('nextjs-app.senaev-com.svc.cluster.local');
        const fetchNotesRemote = createNotesRemoteFetch({
            origin,
            directory,
            inactivityTimeoutMs: 50,
        });
        const stalled = fetchNotesRemote('/stall');

        await expect(stalled).rejects.toThrow();
    });

    it('refuses a certificate and a key of different generations', async () => {
        await writeClientFiles('first.test');
        const keyPath = join(directory, 'tls.key');
        const firstKey = await readFile(keyPath, 'utf8');

        await writeClientFiles('renewed.test');
        await writeFile(keyPath, firstKey);
        const fetchNotesRemote = createNotesRemoteFetch({
            origin,
            directory,
            inactivityTimeoutMs: INACTIVITY_TIMEOUT_MS,
        });
        const mismatched = fetchNotesRemote('/');

        await expect(mismatched).rejects.toThrow('do not match');
    });

    it('fails a connection that never completes the handshake', async () => {
        await writeClientFiles('nextjs-app.senaev-com.svc.cluster.local');
        // Accepts TCP and never answers, so the TLS handshake stalls before any response.
        // The sockets are kept, so the cleanup can destroy them: `close()` leaves open connections.
        const acceptedSockets = new Set<Socket>();
        const silentServer = createTcpServer((socket) => {
            acceptedSockets.add(socket);
        });

        await new Promise<void>((resolve) => {
            silentServer.listen(0, '127.0.0.1', resolve);
        });
        const { port } = silentServer.address() as AddressInfo;

        try {
            const fetchNotesRemote = createNotesRemoteFetch({
                origin: `https://localhost:${port}`,
                directory,
                inactivityTimeoutMs: 50,
            });
            const stalled = fetchNotesRemote('/');

            // The headers deadline starts before the socket connects, so it fires before the inactivity timeout.
            await expect(stalled).rejects.toThrow('No response headers');
        } finally {
            for (const socket of acceptedSockets) {
                socket.destroy();
            }

            await new Promise((resolve) => {
                silentServer.close(resolve);
            });
        }
    });
});
