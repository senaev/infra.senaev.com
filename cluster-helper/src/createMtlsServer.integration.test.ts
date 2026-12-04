import type { AddressInfo } from 'node:net';

import type { FastifyPluginAsync } from 'fastify';
import { Signal } from 'senaev-utils/src/utils/Signal/Signal';
import { createMtlsClient, type MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import {
    CONNECTION_CLOSED_BY_SERVER, createTestCa, fetchWithoutClientCertificate, issueTestCertificate, type TestCa,
} from 'senaev-utils/src/utils/mtls/testPki';
import { parseTlsCredentials, type TlsFiles } from 'senaev-utils/src/utils/mtls/tlsCredentials';
import {
    ALERTMANAGER, N8N, QBITTORRENT, TRAEFIK, VPN_SUBSCRIPTION,
} from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';
import {
    afterAll, beforeAll, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createMtlsServer } from './createMtlsServer';

const sendTelegramMessage = vi.hoisted(() => vi.fn());
const handleAlertmanagerWebhook = vi.hoisted(() => vi.fn());
const sendDailyOverview = vi.hoisted(() => vi.fn());
const recordHeartbeat = vi.fn();
const addJobSearchRecommendations = vi.fn();
const obsidianSyncApi = {
    getMilestones: vi.fn(),
    addJobSearchRecommendations,
};

vi.mock('senaev-utils/src/utils/TelegramApi/sendTelegramMessage', () => {
    return { sendTelegramMessage };
});
vi.mock('./alerts/handleAlertmanagerWebhook', () => {
    return { handleAlertmanagerWebhook };
});
vi.mock('./dailyOverview/sendDailyOverview', () => {
    return { sendDailyOverview };
});
vi.mock('./env', () => {
    return {
        TG_TOKEN_SENAEV_COM_BOT: 'bot-token',
        TG_MEDIA_SERVER_CHAT_ID: 'media-chat',
        JOB_SEARCH_FRAMEWORK_CHAT_ID: 'job-search-chat',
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

const ROUND_ANSWER = {
    apply: {
        title: 'nothing this round',
        text: 'No new position fits.',
    },
    followUps: [],
    improveFramework: {
        title: 'nothing',
        text: 'No change.',
    },
    improveChances: {
        title: 'practice live coding',
        text: 'Company B asks for it.',
    },
};

const ROUND_REPORT = {
    date: '2026-12-03',
    time: '04:00',
    text: JSON.stringify(ROUND_ANSWER),
};

const ROUND_MESSAGE = [
    '**Job search round, 2026-12-03**',
    '**1. Apply: nothing this round.** No new position fits.',
    '**2. Follow up:** nothing needs your move now.',
    '**3. Improve the framework: nothing.** No change.',
    '**4. Improve my chances: practice live coding.** Company B asks for it.',
    'Details: LLM Work Log, 2026-12-03 04:00 UTC',
].join('\n\n');

const publicWebhook = vi.fn();

// Stands in for `createPublicRoutes`, which has its own tests: here only the scope matters.
const publicRoutes: FastifyPluginAsync = (scope) => {
    scope.get('/healthz', (_request, reply) => reply.send('OK'));
    scope.get('/*', (_request, reply) => reply.code(401).send('Unauthorized'));
    scope.post('/telegram-webhook', (_request, reply) => {
        publicWebhook();

        return reply.send('OK');
    });

    return Promise.resolve();
};

const MESSAGE = {
    chatId: '42',
    text: 'hello',
};

let server: Awaited<ReturnType<typeof createMtlsServer>>;
let origin: string;
let testCa: TestCa;
let vpnSubscriptionClient: MtlsClient;
let otherServiceClient: MtlsClient;
let alertmanagerClient: MtlsClient;
let qbittorrentClient: MtlsClient;
let n8nClient: MtlsClient;
let traefikClient: MtlsClient;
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
    server = await createMtlsServer({
        credentials: new Signal(parseTlsCredentials(serverFiles)),
        alertingHeartbeatMonitor: { recordHeartbeat },
        obsidianSyncApi,
        publicRoutes,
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
    n8nClient = await createCallerClient(N8N);
    traefikClient = await createCallerClient(TRAEFIK);
});

beforeEach(() => {
    publicWebhook.mockReset();
    sendTelegramMessage.mockReset().mockResolvedValue(undefined);
    handleAlertmanagerWebhook.mockReset();
    recordHeartbeat.mockReset();
    sendDailyOverview.mockReset().mockResolvedValue({
        messageId: 7,
        text: 'overview',
    });
    addJobSearchRecommendations.mockReset().mockResolvedValue(undefined);
});

afterAll(async () => {
    await Promise.all([
        vpnSubscriptionClient.close(),
        otherServiceClient.close(),
        alertmanagerClient.close(),
        qbittorrentClient.close(),
        n8nClient.close(),
        traefikClient.close(),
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

    it('sends the daily overview for n8n', async () => {
        const response = await n8nClient.fetch('/send-daily-overview?date=2026-12-03', { method: 'GET' });

        expect(response.status).toBe(200);
        expect(sendDailyOverview).toHaveBeenCalledExactlyOnceWith(obsidianSyncApi, '2026-12-03');
    });

    it('delivers a job search round report from n8n to Telegram and the log', async () => {
        const request = postJson(ROUND_REPORT);
        const response = await n8nClient.fetch('/job-search/round-report', request);
        const expectedMessage = expect.objectContaining({
            text: ROUND_MESSAGE,
            chatId: 'job-search-chat',
            token: 'bot-token',
        });

        expect(response.status).toBe(200);
        expect(sendTelegramMessage).toHaveBeenCalledExactlyOnceWith(expectedMessage);
        expect(addJobSearchRecommendations).toHaveBeenCalledExactlyOnceWith({
            date: ROUND_REPORT.date,
            time: ROUND_REPORT.time,
            text: ROUND_MESSAGE,
        });
    });

    it('refuses the n8n routes to the other callers and does nothing', async () => {
        const request = postJson(ROUND_REPORT);

        const otherClients = [
            vpnSubscriptionClient,
            alertmanagerClient,
            qbittorrentClient,
            traefikClient,
            otherServiceClient,
        ];

        for (const client of otherClients) {
            expect((await client.fetch('/send-daily-overview', { method: 'GET' })).status).toBe(403);
            expect((await client.fetch('/job-search/round-report', request)).status).toBe(403);
        }

        expect(sendDailyOverview).not.toHaveBeenCalled();
        expect(sendTelegramMessage).not.toHaveBeenCalled();
        expect(addJobSearchRecommendations).not.toHaveBeenCalled();
    });

    it('refuses the other routes to n8n', async () => {
        const sendMessageRequestResult = sendMessageRequest();

        expect((await n8nClient.fetch('/telegram/send-message', sendMessageRequestResult)).status).toBe(403);
        expect((await n8nClient.fetch('/alertmanager/heartbeat', { method: 'POST' })).status).toBe(403);
        const torrentEventRequest = postJson(TORRENT_EVENT);

        expect((await n8nClient.fetch('/qbittorrent/torrent-event', torrentEventRequest)).status).toBe(403);
        expect((await n8nClient.fetch('/healthz', { method: 'GET' })).status).toBe(403);
        expect(sendTelegramMessage).not.toHaveBeenCalled();
        expect(recordHeartbeat).not.toHaveBeenCalled();
        expect(publicWebhook).not.toHaveBeenCalled();
    });

    it('serves the public routes to Traefik', async () => {
        const health = await traefikClient.fetch('/healthz', { method: 'GET' });

        expect(health.status).toBe(200);
        const body = await health.text();

        expect(body).toBe('OK');
        expect((await traefikClient.fetch('/telegram-webhook', { method: 'POST' })).status).toBe(200);
        expect(publicWebhook).toHaveBeenCalledOnce();
        expect((await traefikClient.fetch('/anything', { method: 'GET' })).status).toBe(401);
    });

    it('refuses the public routes, the catch-all included, to the other callers', async () => {
        for (const client of [
            vpnSubscriptionClient,
            alertmanagerClient,
            qbittorrentClient,
            n8nClient,
        ]) {
            expect((await client.fetch('/healthz', { method: 'GET' })).status).toBe(403);
            expect((await client.fetch('/anything', { method: 'GET' })).status).toBe(403);
            expect((await client.fetch('/telegram-webhook', { method: 'POST' })).status).toBe(403);
        }

        expect((await otherServiceClient.fetch('/healthz', { method: 'GET' })).status).toBe(403);
        expect(publicWebhook).not.toHaveBeenCalled();
    });

    it('refuses the routes of the other callers to Traefik', async () => {
        const sendMessageRequestResult = sendMessageRequest();
        const torrentEventRequest = postJson(TORRENT_EVENT);

        expect((await traefikClient.fetch('/telegram/send-message', sendMessageRequestResult)).status).toBe(403);
        expect((await traefikClient.fetch('/alertmanager/heartbeat', { method: 'POST' })).status).toBe(403);
        expect((await traefikClient.fetch('/qbittorrent/torrent-event', torrentEventRequest)).status).toBe(403);
        expect(sendTelegramMessage).not.toHaveBeenCalled();
        expect(recordHeartbeat).not.toHaveBeenCalled();
    });

    it('refuses an unknown route to a service that is not allowed', async () => {
        expect((await otherServiceClient.fetch('/no-such-route', { method: 'GET' })).status).toBe(403);
    });
});
