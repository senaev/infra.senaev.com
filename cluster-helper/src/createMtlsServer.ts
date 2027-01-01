import Fastify, { type FastifyPluginAsync } from 'fastify';
import type { Signal } from 'senaev-utils/src/utils/Signal/Signal';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer';
import { createMtlsScopeForFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsScopeForFastifyServer';
import type { FastifyRequestWithMtls } from 'senaev-utils/src/utils/mtls/registerMtlsAuthentication';
import type { TlsCredentials } from 'senaev-utils/src/utils/mtls/tlsCredentials';
import {
    ALERTMANAGER, N8N, OBSIDIAN_SYNC, TRAEFIK, VPN_SUBSCRIPTION,
} from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';
import { sendTelegramMessage } from 'senaev-utils/src/utils/TelegramApi/sendTelegramMessage';

import type { AlertingHeartbeatMonitor } from './alerts/alertingHeartbeatMonitor';
import { handleAlertmanagerWebhook } from './alerts/handleAlertmanagerWebhook';
import { sendDailyOverview } from './dailyOverview/sendDailyOverview';
import type { DiaryTrackingItemsReminder } from './diaryTrackingItems/diaryTrackingItemsReminder';
import { registerDiaryTrackingItemsChangedRoute, registerSendDiaryTrackingItemsRoute } from './diaryTrackingItems/registerDiaryTrackingItemsRoutes';
import { MEDIA_WORKSPACES, TG_TOKEN_SENAEV_COM_BOT } from './env';
import type { GoogleCalendarApi } from './familyCalendar/googleCalendarApi';
import type { JobSearchRound } from './jobSearchRound/jobSearchRound';
import { registerJobSearchRoundRoute } from './jobSearchRound/registerJobSearchRoundRoute';
import { logger } from './logger';
import {
    ALLOWED_CALLERS, getQbittorrentMtlsName, MEDIA_SERVER_HELPER_CALLERS, QBITTORRENT_CALLERS,
} from './MTLS_CLIENTS';
import { getMediaServerHelperMtlsName } from './MTLS_SERVERS';
import type { ObsidianSyncApi } from './obsidianSyncApi';
import { formatTorrentEvent, isTorrentEvent } from './qbittorrent/formatTorrentEvent';
import { registerSendTelegramMessageRoute } from './registerSendTelegramMessageRoute';

/** The media workspace whose service, named by `getCallerMtlsName`, sent the request. */
function getMediaWorkspaceOfCaller(
    { mtlsCaller }: Pick<FastifyRequestWithMtls, 'mtlsCaller'>,
    getCallerMtlsName: (workspaceName: string) => string
) {
    const mediaWorkspace = MEDIA_WORKSPACES.find(({ name }) => {
        const callerMtlsName = getCallerMtlsName(name);

        return mtlsCaller?.hasDnsName(callerMtlsName);
    });

    if (!mediaWorkspace) {
        throw new Error('The caller has no media workspace');
    }

    return mediaWorkspace;
}

/**
 * The routes for the services with a certificate of the internal CA. Only the services in
 * `ALLOWED_CALLERS` reach the server at all, and each group of routes below is a scope with an
 * allowlist of its one caller: Alertmanager cannot send arbitrary Telegram messages,
 * vpn-subscription cannot fake an alert, obsidian-sync can only report a changed daily note, and
 * a media-server-helper can only write to the chat of its own media workspace.
 */
export async function createMtlsServer({
    credentials, alertingHeartbeatMonitor, obsidianSyncApi, familyCalendarApi, jobSearchRound, diaryTrackingItemsReminders, publicRoutes,
}: {
    credentials: Signal<TlsCredentials>;
    alertingHeartbeatMonitor: Pick<AlertingHeartbeatMonitor, 'recordHeartbeat'>;
    obsidianSyncApi: Pick<ObsidianSyncApi, 'getMilestones'>;
    familyCalendarApi: Pick<GoogleCalendarApi, 'listEvents'>;
    jobSearchRound: Pick<JobSearchRound, 'start'>;
    /** One reminder for each person, each in the chat of the person. */
    diaryTrackingItemsReminders: readonly Pick<DiaryTrackingItemsReminder, 'person' | 'send' | 'noteChanged'>[];
    /** The routes of the public hosts (`createPublicRoutes`), which Traefik forwards. */
    publicRoutes: FastifyPluginAsync;
}) {
    const server = createMtlsFastifyServer({
        Fastify,
        logger,
        credentials,
        allowedCallers: ALLOWED_CALLERS,
        logController: undefined,
    });

    await createMtlsScopeForFastifyServer(server, [VPN_SUBSCRIPTION], (scope) => {
        registerSendTelegramMessageRoute(scope);
    });

    await createMtlsScopeForFastifyServer(server, [ALERTMANAGER], (scope) => {
        scope.post<{ Body: unknown }>('/alertmanager/webhook', (request, reply) => {
            handleAlertmanagerWebhook(request.body);

            reply.code(204).send();
        });

        // Alertmanager posts the always-firing `alerting-heartbeat` alert here about once a minute.
        // The body is not read: any call proves that vmagent, VMSingle, vmalert and Alertmanager work.
        scope.post('/alertmanager/heartbeat', (_request, reply) => {
            alertingHeartbeatMonitor.recordHeartbeat();

            reply.code(204).send();
        });
    });

    await createMtlsScopeForFastifyServer(server, QBITTORRENT_CALLERS, (scope) => {
        scope.post<{ Body: unknown }>('/qbittorrent/torrent-event', async (request, reply) => {
            const mediaWorkspace = getMediaWorkspaceOfCaller(request as FastifyRequestWithMtls, getQbittorrentMtlsName);

            if (!isTorrentEvent(request.body)) {
                throw new Error('Invalid qBittorrent torrent event payload');
            }

            logger.info({
                mediaWorkspace: mediaWorkspace.name,
                event: request.body.event,
                name: request.body.name,
            }, '🆕 Received qBittorrent torrent event');

            await sendTelegramMessage({
                text: formatTorrentEvent(request.body, mediaWorkspace.domain),
                chatId: mediaWorkspace.telegramChatId,
                token: TG_TOKEN_SENAEV_COM_BOT,
            });
            reply.code(204).send();
        });
    });

    await createMtlsScopeForFastifyServer(server, MEDIA_SERVER_HELPER_CALLERS, (scope) => {
        scope.post<{ Body: { text: string } }>('/media-server/cleanup-notification', {
            schema: {
                body: {
                    type: 'object',
                    required: ['text'],
                    properties: {
                        text: {
                            type: 'string',
                            minLength: 1,
                        },
                    },
                },
            },
        }, async (request, reply) => {
            const mediaWorkspace = getMediaWorkspaceOfCaller(request as FastifyRequestWithMtls, getMediaServerHelperMtlsName);
            const { text } = request.body;

            logger.info({
                mediaWorkspace: mediaWorkspace.name,
                textLength: text.length,
            }, '🆕 Received media server cleanup notification');

            await sendTelegramMessage({
                text,
                chatId: mediaWorkspace.telegramChatId,
                token: TG_TOKEN_SENAEV_COM_BOT,
            });
            reply.code(204).send();
        });
    });

    await createMtlsScopeForFastifyServer(server, [N8N], (scope) => {
        // Called once a day by the n8n `daily-overview` workflow. A GET with a side effect, so that
        // the scheduler needs no body.
        scope.get<{ Querystring: { date?: string } }>('/send-daily-overview', async (request, reply) => {
            try {
                const { messageId } = await sendDailyOverview({
                    obsidianSyncApi,
                    familyCalendarApi,
                    date: request.query.date,
                });

                // Without the text: the titles of the family calendar events are private.
                logger.info({ messageId }, '✅ Daily overview sent');

                return reply.code(200).send({
                    status: 'ok',
                    messageId,
                });
            } catch (error) {
                logger.error(error, '❌ Failed to send daily overview');

                return reply.code(502).send({
                    status: 'error',
                    message: error instanceof Error ? error.message : String(error),
                });
            }
        });

        registerJobSearchRoundRoute(scope, jobSearchRound);
        registerSendDiaryTrackingItemsRoute(scope, diaryTrackingItemsReminders);
    });

    await createMtlsScopeForFastifyServer(server, [OBSIDIAN_SYNC], (scope) => {
        registerDiaryTrackingItemsChangedRoute(scope, diaryTrackingItemsReminders);
    });

    // Every public host. Its routes check the end user themselves (OAuth, secret tokens), and
    // the catch-all `GET /*` stays inside this scope, so another caller gets 403, not 401.
    await createMtlsScopeForFastifyServer(server, [TRAEFIK], async (scope) => {
        await scope.register(publicRoutes);
    });

    return server;
}
