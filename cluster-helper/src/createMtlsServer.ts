import Fastify from 'fastify';
import type { Signal } from 'senaev-utils/src/utils/Signal/Signal';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer';
import { createMtlsScopeForFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsScopeForFastifyServer';
import type { TlsCredentials } from 'senaev-utils/src/utils/mtls/tlsCredentials';
import { sendTelegramMessage } from 'senaev-utils/src/utils/TelegramApi/sendTelegramMessage';

import type { AlertingHeartbeatMonitor } from './alerts/alertingHeartbeatMonitor';
import { handleAlertmanagerWebhook } from './alerts/handleAlertmanagerWebhook';
import {
    ALERTMANAGER, ALLOWED_CALLERS, QBITTORRENT, VPN_SUBSCRIPTION,
} from './MTLS_CLIENTS';
import { TG_MEDIA_SERVER_CHAT_ID, TG_TOKEN_SENAEV_COM_BOT } from './env';
import { logger } from './logger';
import { formatTorrentEvent, isTorrentEvent } from './qbittorrent/formatTorrentEvent';
import { registerSendTelegramMessageRoute } from './registerSendTelegramMessageRoute';

/**
 * The routes for the services with a certificate of the internal CA. Only the services in
 * `ALLOWED_CALLERS` reach the server at all, and each group of routes below is a scope with an
 * allowlist of its one caller: Alertmanager cannot send arbitrary Telegram messages, and
 * vpn-subscription cannot fake an alert.
 */
export async function createMtlsServer({
    credentials, alertingHeartbeatMonitor,
}: {
    credentials: Signal<TlsCredentials>;
    alertingHeartbeatMonitor: Pick<AlertingHeartbeatMonitor, 'recordHeartbeat'>;
}) {
    const server = createMtlsFastifyServer({
        Fastify,
        logger,
        credentials,
        allowedCallers: ALLOWED_CALLERS,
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

    await createMtlsScopeForFastifyServer(server, [QBITTORRENT], (scope) => {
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
    });

    return server;
}
