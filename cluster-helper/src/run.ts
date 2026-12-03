import { randomBytes } from 'node:crypto';

import { createNodeShellApi } from 'senaev-utils/src/nodeShell/nodeShellApi';
import { createMtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import { watchTlsCredentials } from 'senaev-utils/src/utils/mtls/watchTlsCredentials';
import { createShutdownController } from 'senaev-utils/src/utils/process/createShutdownController';
import { callTelegramApi } from 'senaev-utils/src/utils/TelegramApi/callTelegramApi';
import { getCurrentTelegramBotInfo } from 'senaev-utils/src/utils/TelegramApi/getCurrentTelegramBotInfo';
import { sendTelegramEditableMessage } from 'senaev-utils/src/utils/TelegramApi/sendTelegramEditableMessage';
import { sendTelegramMessage } from 'senaev-utils/src/utils/TelegramApi/sendTelegramMessage';

import { createAlertingHeartbeatMonitor } from './alerts/alertingHeartbeatMonitor';
import { createOutageReport } from './alerts/outageReport';
import { createCodeToolsApi } from './codeToolsApi';
import { createInternalServer } from './createInternalServer';
import { createMtlsServer } from './createMtlsServer';
import {
    createPublicRoutes, createPublicServer, TELEGRAM_WEBHOOK_PATH,
} from './createPublicServer';
import {
    API_DOMAIN, TG_CLUSTER_CHAT_ID, TG_SENAEV_COM_BOT_DIRECT_MESSAGE_WITH_OWNER_CHAT_ID, TG_TOKEN_SENAEV_COM_BOT,
} from './env';
import { logger } from './logger';
import {
    CODE_TOOLS_URL, MEDIA_SERVER_HELPER_URL, NODE_SHELL_URL, OBSIDIAN_SYNC_URL,
} from './mtlsServiceUrls';
import { NodeCommandRequests } from './nodeShell/nodeCommandRequests';
import { createObsidianSyncApi } from './obsidianSyncApi';
import { logStartupStep } from './startupTimer';
import { startTorrentOutboxProcessor } from './torrentOutbox';

const HOST = '0.0.0.0';

// Three listeners in one process, and they must stay separate.
//
// INTERNAL_PORT is reachable only from inside the cluster: no ingress points at it. Only the
// kubelet uses it, for the health checks.
// PUBLIC_PORT is what the five ingresses target, until Traefik moves to MTLS_PORT; then it goes.
// MTLS_PORT accepts only services with a certificate of the internal CA, and only the services
// in `ALLOWED_CALLERS` (MTLS_CLIENTS.ts) may call its routes. It also serves the public routes
// to Traefik.
const INTERNAL_PORT = 80;
const PUBLIC_PORT = 3000;
const MTLS_PORT = 8443;
/** In the hostPath volume mounted at /persistent-state (see the cluster-helper Deployment), so it survives a restart of the pod. */
const ALERTING_HEARTBEAT_OUTAGE_FILE = '/persistent-state/alerting-heartbeat.json';

/**
 * Starts the whole service and returns when it is up. The listeners keep the process alive.
 *
 * Nothing is kept in module state: `run` creates every part in order and passes each part to
 * the code that needs it. Each part subscribes with `subscribeShutdown` right after it exists,
 * so on SIGTERM or SIGINT the controller closes them in the reverse order of creation, one after
 * another and then exits: the servers first, so that the requests in progress can still use the
 * mTLS clients, then the clients, then the certificate watcher. A failed start is thrown
 * to the caller, which exits with 1.
 */
export async function run(): Promise<void> {
    logStartupStep('modules loaded');

    const subscribeShutdown = createShutdownController(
        process,
        (error) => logger.error(error, '❌ Failed to close a part of the service')
    );
    let isReady = false;

    const certificates = await watchTlsCredentials({ logger });

    subscribeShutdown(() => certificates.stop());

    // One client for each service, because a client sends its certificate to one origin only.
    const createServiceClient = (origin: string) => {
        const client = createMtlsClient({
            origin,
            credentials: certificates.credentials,
        });

        subscribeShutdown(() => client.close());

        return client;
    };
    const obsidianSyncClient = createServiceClient(OBSIDIAN_SYNC_URL);
    const obsidianSyncApi = createObsidianSyncApi(obsidianSyncClient);
    const codeToolsClient = createServiceClient(CODE_TOOLS_URL);
    const codeToolsApi = createCodeToolsApi(codeToolsClient);
    const mediaServerHelperClient = createServiceClient(MEDIA_SERVER_HELPER_URL);
    const nodeShellClient = createServiceClient(NODE_SHELL_URL);
    const nodeCommandRequests = new NodeCommandRequests({
        nodeShell: createNodeShellApi(nodeShellClient),
        postApprovalMessage: ({
            text, replyMarkup, onSendError,
        }) => sendTelegramEditableMessage({
            chatId: TG_SENAEV_COM_BOT_DIRECT_MESSAGE_WITH_OWNER_CHAT_ID,
            text,
            token: TG_TOKEN_SENAEV_COM_BOT,
            replyMarkup,
            onSendError,
        }),
        logger,
    });

    logStartupStep('mTLS clients started');

    const botUser = await getCurrentTelegramBotInfo(TG_TOKEN_SENAEV_COM_BOT);

    logger.info({ botUser }, '✅ Bot user');
    logStartupStep('bot info fetched');

    const webhookSecretToken = randomBytes(32).toString('hex');
    const publicRoutes = createPublicRoutes({
        obsidianSyncApi,
        codeToolsApi,
        nodeCommandRequests,
        botUser,
        webhookSecretToken,
    });
    const publicServer = await createPublicServer(publicRoutes);

    logStartupStep('public routes registered');

    const alertingHeartbeatMonitor = createAlertingHeartbeatMonitor({
        notify: async (text) => {
            await sendTelegramMessage({
                chatId: TG_CLUSTER_CHAT_ID,
                text,
                token: TG_TOKEN_SENAEV_COM_BOT,
            });
        },
        outageReport: createOutageReport(ALERTING_HEARTBEAT_OUTAGE_FILE),
    });

    subscribeShutdown(() => alertingHeartbeatMonitor.stop());

    const internalServer = createInternalServer({ isReady: () => isReady });
    const mtlsServer = await createMtlsServer({
        credentials: certificates.credentials,
        alertingHeartbeatMonitor,
        obsidianSyncApi,
        publicRoutes,
    });

    subscribeShutdown(async () => {
        // Wait for every server, also after one fails: the client closes next and the others may still serve requests.
        const results = await Promise.allSettled([
            internalServer.close(),
            publicServer.close(),
            mtlsServer.close(),
        ]);
        const errors = results.flatMap((result) => result.status === 'rejected' ? [result.reason] : []);

        if (errors.length) {
            throw new AggregateError(errors, 'Failed to close a server');
        }
    });

    await startTorrentOutboxProcessor({
        client: mediaServerHelperClient,
        subscribeShutdown,
    });
    logger.info('✅ Torrent outbox processor started');
    logStartupStep('torrent outbox processor started');

    alertingHeartbeatMonitor.start();

    await internalServer.listen({
        port: INTERNAL_PORT,
        host: HOST,
    });
    logger.info({ port: INTERNAL_PORT }, '✅ Internal server listening');
    logStartupStep('internal server listening');

    await publicServer.listen({
        port: PUBLIC_PORT,
        host: HOST,
    });
    logger.info({ port: PUBLIC_PORT }, '✅ Public server listening');
    logStartupStep('public server listening');

    await mtlsServer.listen({
        port: MTLS_PORT,
        host: HOST,
    });
    logger.info({ port: MTLS_PORT }, '✅ mTLS server listening');
    logStartupStep('mtls server listening');

    // Ready as soon as all listeners are up, deliberately before setWebhook below.
    // Gating readiness on a Telegram call would let a Telegram outage drop this pod from
    // the Service endpoints, which would also cut off Alertmanager delivery on the
    // mTLS port. A hard setWebhook failure still exits and restarts the pod.
    isReady = true;
    logger.info('✅ Cluster helper is ready');
    // Subscribed last, so it runs first: the pod leaves the Service endpoints before any part closes.
    subscribeShutdown(() => {
        logger.info('🛑 Shutting down');
        isReady = false;
    });

    const webhookUrl = `https://${API_DOMAIN}${TELEGRAM_WEBHOOK_PATH}`;

    await callTelegramApi({
        method: 'setWebhook',
        token: TG_TOKEN_SENAEV_COM_BOT,
        body: {
            url: webhookUrl,
            secret_token: webhookSecretToken,
            allowed_updates: [
                'message',
                'channel_post',
                'callback_query',
            ],
        },
    });
    logger.info({ webhookUrl }, '✅ Webhook set');
    logStartupStep('webhook set');
}
