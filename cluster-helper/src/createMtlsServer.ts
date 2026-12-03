import Fastify from 'fastify';
import type { Signal } from 'senaev-utils/src/utils/Signal/Signal';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer';
import { registerMtlsCallerAllowlist } from 'senaev-utils/src/utils/mtls/registerMtlsCallerAllowlist';
import type { TlsCredentials } from 'senaev-utils/src/utils/mtls/tlsCredentials';
import { sendTelegramMessage } from 'senaev-utils/src/utils/TelegramApi/sendTelegramMessage';

import type { AlertingHeartbeatMonitor } from './alerts/alertingHeartbeatMonitor';
import { handleAlertmanagerWebhook } from './alerts/handleAlertmanagerWebhook';
import {
    ALERTMANAGER, ALLOWED_CALLERS, QBITTORRENT, VPN_SUBSCRIPTION,
} from './callers';
import { TG_MEDIA_SERVER_CHAT_ID, TG_TOKEN_SENAEV_COM_BOT } from './env';
import { logger } from './logger';
import { formatTorrentEvent, isTorrentEvent } from './qbittorrent/formatTorrentEvent';
import { registerSendTelegramMessageRoute } from './registerSendTelegramMessageRoute';

/**
 * The routes for the services with a certificate of the internal CA. Only the services in
 * `ALLOWED_CALLERS` reach the server at all, and each group of routes below is registered in its
 * own Fastify scope with an allowlist of its one caller: Alertmanager cannot send arbitrary
 * Telegram messages, and vpn-subscription cannot fake an alert.
 */
export function createMtlsServer({
    credentials, alertingHeartbeatMonitor,
}: {
    credentials: Signal<TlsCredentials>;
    alertingHeartbeatMonitor: Pick<AlertingHeartbeatMonitor, 'recordHeartbeat'>;
}) {
    const server = createMtlsFastifyServer({
        Fastify,
        logger,
        credentials,
    });

    // First, so the check covers every route registered below and the 404 handler. The caller
    // is already authenticated by `createMtlsFastifyServer`.
    registerMtlsCallerAllowlist(server, ALLOWED_CALLERS);

    void server.register((scope, _options, done) => {
        registerMtlsCallerAllowlist(scope, [VPN_SUBSCRIPTION]);
        registerSendTelegramMessageRoute(scope);
        done();
    });

    void server.register((scope, _options, done) => {
        registerMtlsCallerAllowlist(scope, [ALERTMANAGER]);

        scope.post<{ Body: unknown }>('/alertmanager/webhook', (request, reply) => {
            handleAlertmanagerWebhook(request.body);

            reply.code(204).send();
        });

        // Alertmanager posts the always-firing `alerting-heartbeat` alert here about once a minute.
        // The body is not read: any call proves that vmagent, VMSingle, vmalert and Alertmanager work.
        scope.post('/alertmanager/heartbeat', async (_request, reply) => {
            await alertingHeartbeatMonitor.recordHeartbeat();

            reply.code(204).send();
        });
        done();
    });

    void server.register((scope, _options, done) => {
        registerMtlsCallerAllowlist(scope, [QBITTORRENT]);

        scope.post<{ Body: unknown }>('/qbittorrent/torrent-event', async (request, reply) => {
            if (!isTorrentEvent(request.body)) {
                throw new Error('Invalid qBittorrent torrent event payload');
            }

            logger.info({
                event: request.body.event,
                name: request.body.name,
            }, '🆕 Received qBittorrent torrent event');

            await sendTelegramMessage({
                text: formatTorrentEvent(request.body),
                chatId: TG_MEDIA_SERVER_CHAT_ID,
                token: TG_TOKEN_SENAEV_COM_BOT,
            });
            reply.code(204).send();
        });
        done();
    });

    return server;
}
