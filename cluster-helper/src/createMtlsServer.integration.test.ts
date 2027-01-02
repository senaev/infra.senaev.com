import type { AddressInfo } from 'node:net';

import type { FastifyPluginAsync } from 'fastify';
import { Signal } from 'senaev-utils/src/utils/Signal/Signal';
import { createMtlsClient, type MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import {
    CONNECTION_CLOSED_BY_SERVER, createTestCa, fetchWithoutClientCertificate, issueTestCertificate, type TestCa,
} from 'senaev-utils/src/utils/mtls/testPki';
import { parseTlsCredentials, type TlsFiles } from 'senaev-utils/src/utils/mtls/tlsCredentials';
import {
    ALERTMANAGER, N8N, OBSIDIAN_SYNC, TRAEFIK, VPN_SUBSCRIPTION,
} from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';
import {
    afterAll, beforeAll, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createMtlsServer } from './createMtlsServer';
import type { DiaryTrackingItemsReminder } from './diaryTrackingItems/diaryTrackingItemsReminder';

const sendTelegramMessage = vi.hoisted(() => vi.fn());
const handleAlertmanagerWebhook = vi.hoisted(() => vi.fn());
const sendDailyOverview = vi.hoisted(() => vi.fn());
const recordHeartbeat = vi.fn();
const startJobSearchRound = vi.fn<() => Promise<void> | undefined>();
const sendDiaryTrackingItems = vi.fn<DiaryTrackingItemsReminder['send']>();
const diaryTrackingItemsNoteChanged = vi.fn<DiaryTrackingItemsReminder['noteChanged']>();
const obsidianSyncApi = {
    getMilestones: vi.fn(),
};
const familyCalendarApi = { listEvents: vi.fn() };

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
        MEDIA_WORKSPACES: [
            {
                name: 'first',
                telegramChatId: 'first-media-chat',
                domain: 'first.test',
            },
            {
                name: 'second',
                telegramChatId: 'second-media-chat',
                domain: 'second.test',
            },
        ],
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
let obsidianSyncClient: MtlsClient;
let alertmanagerClient: MtlsClient;
let qbittorrentClient: MtlsClient;
let secondQbittorrentClient: MtlsClient;
let mediaServerHelperClient: MtlsClient;
let secondMediaServerHelperClient: MtlsClient;
let n8nClient: MtlsClient;
let traefikClient: MtlsClient;
let serverFiles: TlsFiles;

function createClient(files: TlsFiles): MtlsClient {
    return createMtlsClient({
        origin,
        credentials: new Signal(parseTlsCredentials(files)),
        responseTimeoutMs: undefined,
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
        familyCalendarApi,
        jobSearchRound: { start: startJobSearchRound },
        diaryTrackingItemsReminders: [
            {
                person: 'senaev',
                send: sendDiaryTrackingItems,
                noteChanged: diaryTrackingItemsNoteChanged,
            },
        ],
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
        dnsName: 'nextjs-app.senaev-com.svc.cluster.local',
        usage: 'client',
    });

    otherServiceClient = createClient(issueTestCertificateResult2);
    obsidianSyncClient = await createCallerClient(OBSIDIAN_SYNC);
    alertmanagerClient = await createCallerClient(ALERTMANAGER);
    qbittorrentClient = await createCallerClient('first-qbittorrent.senaev-com.svc.cluster.local');
    secondQbittorrentClient = await createCallerClient('second-qbittorrent.senaev-com.svc.cluster.local');
    mediaServerHelperClient = await createCallerClient('first-media-server-helper.senaev-com.svc.cluster.local');
    secondMediaServerHelperClient = await createCallerClient('second-media-server-helper.senaev-com.svc.cluster.local');
    n8nClient = await createCallerClient(N8N);
    traefikClient = await createCallerClient(TRAEFIK);
});

beforeEach(() => {
    publicWebhook.mockReset();
    sendTelegramMessage.mockReset().mockResolvedValue(undefined);
    handleAlertmanagerWebhook.mockReset();
    recordHeartbeat.mockReset();
    sendDailyOverview.mockReset().mockResolvedValue({ messageId: 7 });
    startJobSearchRound.mockReset().mockResolvedValue(undefined);
    sendDiaryTrackingItems.mockReset().mockResolvedValue({
        status: 'sent',
        date: '2026-12-13',
    });
    diaryTrackingItemsNoteChanged.mockReset().mockResolvedValue(undefined);
});

afterAll(async () => {
    await Promise.all([
        vpnSubscriptionClient.close(),
        otherServiceClient.close(),
        obsidianSyncClient.close(),
        alertmanagerClient.close(),
        qbittorrentClient.close(),
        secondQbittorrentClient.close(),
        mediaServerHelperClient.close(),
        secondMediaServerHelperClient.close(),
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

    it('posts a torrent event to the chat of the media workspace of its qBittorrent', async () => {
        const request = postJson(TORRENT_EVENT);
        const responses = [
            await qbittorrentClient.fetch('/qbittorrent/torrent-event', request),
            await secondQbittorrentClient.fetch('/qbittorrent/torrent-event', request),
        ];

        const statuses = responses.map(({ status }) => status);

        expect(statuses).toEqual([
            204,
            204,
        ]);
        expect(sendTelegramMessage.mock.calls).toEqual([
            [
                {
                    chatId: 'first-media-chat',
                    token: 'bot-token',
                    text: expect.stringContaining('https://qbittorrent.first.test/') as string,
                },
            ],
            [
                {
                    chatId: 'second-media-chat',
                    token: 'bot-token',
                    text: expect.stringContaining('https://qbittorrent.second.test/') as string,
                },
            ],
        ]);
    });

    it('refuses the torrent event to Alertmanager and the alerts to qBittorrent', async () => {
        const request = postJson(TORRENT_EVENT);

        expect((await alertmanagerClient.fetch('/qbittorrent/torrent-event', request)).status).toBe(403);
        expect((await qbittorrentClient.fetch('/alertmanager/heartbeat', { method: 'POST' })).status).toBe(403);
        expect(sendTelegramMessage).not.toHaveBeenCalled();
        expect(recordHeartbeat).not.toHaveBeenCalled();
    });

    it('posts a cleanup notification to the chat of the media workspace of its media-server-helper', async () => {
        const request = postJson({ text: 'cleaned' });
        const responses = [
            await mediaServerHelperClient.fetch('/media-server/cleanup-notification', request),
            await secondMediaServerHelperClient.fetch('/media-server/cleanup-notification', request),
        ];

        const statuses = responses.map(({ status }) => status);

        expect(statuses).toEqual([
            204,
            204,
        ]);
        expect(sendTelegramMessage.mock.calls).toEqual([
            [
                {
                    chatId: 'first-media-chat',
                    token: 'bot-token',
                    text: 'cleaned',
                },
            ],
            [
                {
                    chatId: 'second-media-chat',
                    token: 'bot-token',
                    text: 'cleaned',
                },
            ],
        ]);
    });

    it('refuses a cleanup notification without a text', async () => {
        const request = postJson({});
        const response = await mediaServerHelperClient.fetch('/media-server/cleanup-notification', request);

        expect(response.status).toBe(400);
        expect(sendTelegramMessage).not.toHaveBeenCalled();
    });

    it('refuses the cleanup notification to the other callers and the other routes to media-server-helper', async () => {
        const request = postJson({ text: 'cleaned' });

        for (const client of [
            vpnSubscriptionClient,
            alertmanagerClient,
            qbittorrentClient,
            n8nClient,
            traefikClient,
            obsidianSyncClient,
            otherServiceClient,
        ]) {
            expect((await client.fetch('/media-server/cleanup-notification', request)).status).toBe(403);
        }

        const sendMessageRequestResult = sendMessageRequest();
        const torrentEventRequest = postJson(TORRENT_EVENT);

        expect((await mediaServerHelperClient.fetch('/telegram/send-message', sendMessageRequestResult)).status).toBe(403);
        expect((await mediaServerHelperClient.fetch('/qbittorrent/torrent-event', torrentEventRequest)).status).toBe(403);
        expect(sendTelegramMessage).not.toHaveBeenCalled();
    });

    it('sends the daily overview for n8n', async () => {
        const response = await n8nClient.fetch('/send-daily-overview?date=2026-12-03', { method: 'GET' });

        expect(response.status).toBe(200);
        expect(sendDailyOverview).toHaveBeenCalledExactlyOnceWith({
            obsidianSyncApi,
            familyCalendarApi,
            date: '2026-12-03',
        });
    });

    it('starts a job search round for n8n', async () => {
        const response = await n8nClient.fetch('/job-search/round', { method: 'POST' });

        expect(response.status).toBe(202);
        expect(startJobSearchRound).toHaveBeenCalledOnce();
    });

    it('refuses the n8n routes to the other callers and does nothing', async () => {
        const otherClients = [
            vpnSubscriptionClient,
            alertmanagerClient,
            qbittorrentClient,
            traefikClient,
            otherServiceClient,
        ];

        for (const client of otherClients) {
            expect((await client.fetch('/send-daily-overview', { method: 'GET' })).status).toBe(403);
            expect((await client.fetch('/job-search/round', { method: 'POST' })).status).toBe(403);
        }

        expect(sendDailyOverview).not.toHaveBeenCalled();
        expect(sendTelegramMessage).not.toHaveBeenCalled();
        expect(startJobSearchRound).not.toHaveBeenCalled();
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

    it('sends the diary tracking items message of the given day for n8n', async () => {
        const sendRequest = postJson({ date: '2026-12-13' });
        const response = await n8nClient.fetch('/diary-tracking-items/send', sendRequest);
        const body = await response.json() as unknown;

        expect(response.status).toBe(200);
        expect(body).toEqual({
            status: 'ok',
            date: '2026-12-13',
            results: [
                {
                    person: 'senaev',
                    result: 'sent',
                },
            ],
        });
        expect(sendDiaryTrackingItems).toHaveBeenCalledExactlyOnceWith('2026-12-13');
    });

    it('refuses to send the diary tracking items message without a date', async () => {
        const sendRequest = postJson({});
        const response = await n8nClient.fetch('/diary-tracking-items/send', sendRequest);

        expect(response.status).toBe(400);
        expect(sendDiaryTrackingItems).not.toHaveBeenCalled();
    });

    it('updates the diary tracking items message of the person when obsidian-sync reports a changed daily note', async () => {
        const changedRequest = postJson({
            date: '2026-12-13',
            person: 'senaev',
        });
        const otherPersonRequest = postJson({
            date: '2026-12-13',
            person: 'nobody',
        });
        const response = await obsidianSyncClient.fetch('/diary-tracking-items/changed', changedRequest);
        const otherPersonResponse = await obsidianSyncClient.fetch('/diary-tracking-items/changed', otherPersonRequest);

        expect(response.status).toBe(200);
        expect(otherPersonResponse.status).toBe(404);
        expect(diaryTrackingItemsNoteChanged).toHaveBeenCalledExactlyOnceWith('2026-12-13');
    });

    it('refuses the diary tracking items routes to every other caller and does nothing', async () => {
        const changedRequest = postJson({ date: '2026-12-13' });

        for (const client of [
            vpnSubscriptionClient,
            alertmanagerClient,
            qbittorrentClient,
            traefikClient,
            otherServiceClient,
            obsidianSyncClient,
        ]) {
            expect((await client.fetch('/diary-tracking-items/send', { method: 'POST' })).status).toBe(403);
        }

        for (const client of [
            vpnSubscriptionClient,
            alertmanagerClient,
            qbittorrentClient,
            traefikClient,
            otherServiceClient,
            n8nClient,
        ]) {
            expect((await client.fetch('/diary-tracking-items/changed', changedRequest)).status).toBe(403);
        }

        expect(sendDiaryTrackingItems).not.toHaveBeenCalled();
        expect(diaryTrackingItemsNoteChanged).not.toHaveBeenCalled();
    });

    it('refuses the other routes to obsidian-sync', async () => {
        const sendMessageRequestResult = sendMessageRequest();

        expect((await obsidianSyncClient.fetch('/telegram/send-message', sendMessageRequestResult)).status).toBe(403);
        expect((await obsidianSyncClient.fetch('/send-daily-overview', { method: 'GET' })).status).toBe(403);
        expect((await obsidianSyncClient.fetch('/job-search/round', { method: 'POST' })).status).toBe(403);
        expect((await obsidianSyncClient.fetch('/healthz', { method: 'GET' })).status).toBe(403);
        expect(sendTelegramMessage).not.toHaveBeenCalled();
        expect(startJobSearchRound).not.toHaveBeenCalled();
    });

    it('refuses an unknown route to a service that is not allowed', async () => {
        expect((await otherServiceClient.fetch('/no-such-route', { method: 'GET' })).status).toBe(403);
    });
});
