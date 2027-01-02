import type { AddressInfo } from 'node:net';

import { ValueSignal } from 'senaev-utils/src/utils/ValueSignal/ValueSignal';
import { createMtlsClient, type MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import {
    CONNECTION_CLOSED_BY_SERVER, createTestCa, fetchWithoutClientCertificate, issueTestCertificate, type TestCa,
} from 'senaev-utils/src/utils/mtls/testPki';
import { parseTlsCredentials, type TlsFiles } from 'senaev-utils/src/utils/mtls/tlsCredentials';
import {
    afterAll, beforeAll, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { CLUSTER_HELPER, VPN_SUBSCRIPTION } from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';

import { createTorrentFileReceiver } from './torrentFileReceiver';

const writeFile = vi.fn<(buffer: Buffer, fileName: string) => string>();

let server: ReturnType<typeof createTorrentFileReceiver>;
let origin: string;
let testCa: TestCa;
let clusterHelperClient: MtlsClient;
let otherServiceClient: MtlsClient;

function createClient(files: TlsFiles): MtlsClient {
    return createMtlsClient({
        origin,
        credentials: new ValueSignal(parseTlsCredentials(files)),
        responseTimeoutMs: undefined,
    });
}

function postTorrentFile(body: unknown): RequestInit {
    return {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    };
}

beforeAll(async () => {
    const ca = await createTestCa();
    const serverFiles = await issueTestCertificate({
        ca,
        dnsName: 'localhost',
        usage: 'server',
    });

    testCa = ca;
    server = createTorrentFileReceiver(new ValueSignal(parseTlsCredentials(serverFiles)), writeFile);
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

    clusterHelperClient = createClient(issueTestCertificateResult);
    const issueTestCertificateResult2 = await issueTestCertificate({
        ca,
        dnsName: VPN_SUBSCRIPTION,
        usage: 'client',
    });

    otherServiceClient = createClient(issueTestCertificateResult2);
});

beforeEach(() => {
    writeFile.mockReset().mockReturnValue('/torrents/a.torrent');
});

afterAll(async () => {
    await Promise.all([
        clusterHelperClient.close(),
        otherServiceClient.close(),
        server.close(),
    ]);
});

describe('createTorrentFileReceiver', () => {
    it('writes the file that cluster-helper sends', async () => {
        const postTorrentFileResult = postTorrentFile({
            fileName: 'a.torrent',
            contentBase64: Buffer.from('data').toString('base64'),
        });
        const response = await clusterHelperClient.fetch('/torrent-files', postTorrentFileResult);

        expect(response.status).toBe(200);
        const fromResult = Buffer.from('data');

        expect(writeFile).toHaveBeenCalledExactlyOnceWith(fromResult, 'a.torrent');
    });

    it('accepts an encoded torrent larger than Fastify’s default request limit', async () => {
        const file = Buffer.alloc(800 * 1024, 1);
        const postTorrentFileResult = postTorrentFile({
            fileName: 'large.torrent',
            contentBase64: file.toString('base64'),
        });
        const response = await clusterHelperClient.fetch('/torrent-files', postTorrentFileResult);

        expect(server.initialConfig.bodyLimit).toBe(50 * 1024 * 1024);
        expect(response.status).toBe(200);
        const expectedType = expect.any(Buffer);

        expect(writeFile).toHaveBeenCalledExactlyOnceWith(expectedType, 'large.torrent');
        const equalsResult = writeFile.mock.lastCall?.[0].equals(file);

        expect(equalsResult).toBe(true);
    });

    it('answers 400 to an invalid body and to an empty file, and writes nothing', async () => {
        const postTorrentFileResult = postTorrentFile({ fileName: 'a.torrent' });
        const invalid = await clusterHelperClient.fetch('/torrent-files', postTorrentFileResult);
        const postTorrentFileResult2 = postTorrentFile({
            fileName: 'a.torrent',
            contentBase64: '',
        });
        const empty = await clusterHelperClient.fetch('/torrent-files', postTorrentFileResult2);

        expect(invalid.status).toBe(400);
        expect(empty.status).toBe(400);
        expect(writeFile).not.toHaveBeenCalled();
    });

    it('refuses another service with a valid certificate and writes nothing', async () => {
        const postTorrentFileResult = postTorrentFile({
            fileName: 'a.torrent',
            contentBase64: Buffer.from('data').toString('base64'),
        });
        const response = await otherServiceClient.fetch('/torrent-files', postTorrentFileResult);

        expect(response.status).toBe(403);
        expect(writeFile).not.toHaveBeenCalled();
    });

    it('refuses a caller without a certificate at the handshake', async () => {
        const postTorrentFileResult = postTorrentFile({});
        const fetchWithoutClientCertificateResult = fetchWithoutClientCertificate(`${origin}/torrent-files`, testCa, postTorrentFileResult);

        await expect(fetchWithoutClientCertificateResult).rejects.toMatchObject({ cause: { code: CONNECTION_CLOSED_BY_SERVER } });
        expect(writeFile).not.toHaveBeenCalled();
    });
});
