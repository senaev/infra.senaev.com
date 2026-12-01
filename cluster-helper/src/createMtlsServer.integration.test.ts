import type { AddressInfo } from 'node:net';

import { Signal } from 'senaev-utils/src/utils/Signal/Signal';
import { createMtlsClient, type MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import {
    CONNECTION_CLOSED_BY_SERVER, createTestCa, fetchWithoutClientCertificate, issueTestCertificate, type TestCa,
} from 'senaev-utils/src/utils/mtls/testPki';
import { parseTlsCredentials, type TlsFiles } from 'senaev-utils/src/utils/mtls/tlsCredentials';
import {
    afterAll, beforeAll, beforeEach, describe, expect, it, vi,
} from 'vitest';

import {
    ALERTMANAGER, QBITTORRENT, VPN_SUBSCRIPTION,
} from './callers';
import { createMtlsServer } from './createMtlsServer';

const sendTelegramMessage = vi.hoisted(() => vi.fn());
const handleAlertmanagerWebhook = vi.hoisted(() => vi.fn());
const recordHeartbeat = vi.fn();

vi.mock('senaev-utils/src/utils/TelegramApi/sendTelegramMessage', () => {
    return { sendTelegramMessage };
});
vi.mock('./alerts/handleAlertmanagerWebhook', () => {
    return { handleAlertmanagerWebhook };
});
vi.mock('./env', () => {
    return {
        TG_TOKEN_SENAEV_COM_BOT: 'bot-token',
        TG_MEDIA_SERVER_CHAT_ID: 'media-chat',
    };
});

const TORRENT_EVENT = {
    event: 'torrent_added',
    name: 'Some.Movie.2026',
    category: '',
    tags: '',
    contentPath: '/downloads/Some.Movie.2026',
    rootPath: '/downloads/Some.Movie.2026',
    savePath: '/downloads',
    fileCount: '1',
    sizeBytes: '1024',
    tracker: '',
};

const MESSAGE = {
    chatId: '42',
    text: 'hello',
};

let server: ReturnType<typeof createMtlsServer>;
let origin: string;
let testCa: TestCa;
let vpnSubscriptionClient: MtlsClient;
let otherServiceClient: MtlsClient;
let alertmanagerClient: MtlsClient;
let qbittorrentClient: MtlsClient;
let serverFiles: TlsFiles;

function createClient(files: TlsFiles): MtlsClient {
    return createMtlsClient({
        origin,
        credentials: new Signal(parseTlsCredentials(files)),
    });
}

function postJson(body: unknown): RequestInit {
    return {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    };
}

async function createCallerClient(dnsName: string): Promise<MtlsClient> {
    const files = await issueTestCertificate({
        ca: testCa,
        dnsName,
        usage: 'client',
    });

    return createClient(files);
}

function sendMessageRequest(): RequestInit {
    return {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(MESSAGE),
    };
}

beforeAll(async () => {
    const ca = await createTestCa();

    testCa = ca;
    serverFiles = await issueTestCertificate({
        ca,
        dnsName: 'localhost',
        usage: 'server',
    });
    server = createMtlsServer({
        credentials: new Signal(parseTlsCredentials(serverFiles)),
        alertingHeartbeatMonitor: { recordHeartbeat },
    });
    await server.listen({
        port: 0,
        host: '127.0.0.1',
    });
    origin = `https://localhost:${(server.server.address() as AddressInfo).port}`;
    const issueTestCertificateResult = await issueTestCertificate({
        ca,
        dnsName: VPN_SUBSCRIPTION,
        usage: 'client',
    });

    vpnSubscriptionClient = createClient(issueTestCertificateResult);
    const issueTestCertificateResult2 = await issueTestCertificate({
        ca,
        dnsName: 'obsidian-sync.senaev-com.svc.cluster.local',
        usage: 'client',
    });

    otherServiceClient = createClient(issueTestCertificateResult2);
    alertmanagerClient = await createCallerClient(ALERTMANAGER);
    qbittorrentClient = await createCallerClient(QBITTORRENT);
});

beforeEach(() => {
    sendTelegramMessage.mockReset().mockResolvedValue(undefined);
    handleAlertmanagerWebhook.mockReset();
    recordHeartbeat.mockReset().mockResolvedValue(undefined);
});

afterAll(async () => {
    await Promise.all([
        vpnSubscriptionClient.close(),
        otherServiceClient.close(),
        alertmanagerClient.close(),
        qbittorrentClient.close(),
        server.close(),
    ]);
});

describe('the mTLS server of cluster-helper', () => {
    it('sends a Telegram message for vpn-subscription with the bot token', async () => {
        const sendMessageRequestResult = sendMessageRequest();
        const response = await vpnSubscriptionClient.fetch('/telegram/send-message', sendMessageRequestResult);

        expect(response.status).toBe(204);
        expect(sendTelegramMessage).toHaveBeenCalledExactlyOnceWith({
            ...MESSAGE,
            token: 'bot-token',
        });
    });

    it('refuses another service with a valid certificate and sends nothing', async () => {
        const sendMessageRequestResult = sendMessageRequest();
        const response = await otherServiceClient.fetch('/telegram/send-message', sendMessageRequestResult);

        expect(response.status).toBe(403);
        expect(sendTelegramMessage).not.toHaveBeenCalled();
    });

    it('refuses a caller without a certificate at the handshake and sends nothing', async () => {
        const sendMessageRequestResult = sendMessageRequest();
        const fetchWithoutClientCertificateResult = fetchWithoutClientCertificate(`${origin}/telegram/send-message`, testCa, sendMessageRequestResult);

        await expect(fetchWithoutClientCertificateResult).rejects.toMatchObject({ cause: { code: CONNECTION_CLOSED_BY_SERVER } });
        expect(sendTelegramMessage).not.toHaveBeenCalled();
    });

    it('refuses the Alertmanager routes to vpn-subscription', async () => {
        expect((await vpnSubscriptionClient.fetch('/alertmanager/heartbeat', { method: 'POST' })).status).toBe(403);
        expect(recordHeartbeat).not.toHaveBeenCalled();
    });

    it('records a heartbeat from Alertmanager', async () => {
        const response = await alertmanagerClient.fetch('/alertmanager/heartbeat', { method: 'POST' });

        expect(response.status).toBe(204);
        expect(recordHeartbeat).toHaveBeenCalledOnce();
    });

    it('passes an alert from Alertmanager to the webhook handler', async () => {
        const alert = { alerts: [] };
        const request = postJson(alert);
        const response = await alertmanagerClient.fetch('/alertmanager/webhook', request);

        expect(response.status).toBe(204);
        expect(handleAlertmanagerWebhook).toHaveBeenCalledExactlyOnceWith(alert);
    });

    it('refuses the Telegram relay to Alertmanager and sends nothing', async () => {
        const sendMessageRequestResult = sendMessageRequest();
        const response = await alertmanagerClient.fetch('/telegram/send-message', sendMessageRequestResult);

        expect(response.status).toBe(403);
        expect(sendTelegramMessage).not.toHaveBeenCalled();
    });

    it('posts a torrent event from qBittorrent to the media server chat', async () => {
        const request = postJson(TORRENT_EVENT);
        const response = await qbittorrentClient.fetch('/qbittorrent/torrent-event', request);
        const expectedMessage = expect.objectContaining({
            chatId: 'media-chat',
            token: 'bot-token',
        });

        expect(response.status).toBe(204);
        expect(sendTelegramMessage).toHaveBeenCalledExactlyOnceWith(expectedMessage);
    });

    it('refuses the torrent event to Alertmanager and the alerts to qBittorrent', async () => {
        const request = postJson(TORRENT_EVENT);

        expect((await alertmanagerClient.fetch('/qbittorrent/torrent-event', request)).status).toBe(403);
        expect((await qbittorrentClient.fetch('/alertmanager/heartbeat', { method: 'POST' })).status).toBe(403);
        expect(sendTelegramMessage).not.toHaveBeenCalled();
        expect(recordHeartbeat).not.toHaveBeenCalled();
    });

    it('refuses an unknown route to a service that is not allowed', async () => {
        expect((await otherServiceClient.fetch('/no-such-route', { method: 'GET' })).status).toBe(403);
    });
});
