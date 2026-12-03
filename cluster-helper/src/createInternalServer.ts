import Fastify from 'fastify';
import { createHealthServer } from 'senaev-utils/src/utils/http/createHealthServer';
import { sendTelegramMessage } from 'senaev-utils/src/utils/TelegramApi/sendTelegramMessage';

import { sendDailyOverview } from './dailyOverview/sendDailyOverview';
import { JOB_SEARCH_FRAMEWORK_CHAT_ID, TG_TOKEN_SENAEV_COM_BOT } from './env';
import { logger } from './logger';
import type { ObsidianSyncApi } from './obsidianSyncApi';
import { registerJobSearchRoundReportRoute } from './registerJobSearchRoundReportRoute';
import { registerSendTelegramMessageRoute } from './registerSendTelegramMessageRoute';

/**
 * The routes that only the cluster itself may call: no ingress points at this server. They carry
 * no authentication and must never face the internet, above all /telegram/send-message, which
 * sends arbitrary messages with the bot token and would be an open relay if exposed. Its only
 * caller besides the kubelet is n8n, which addresses it as http://cluster-helper. Alertmanager,
 * qBittorrent and vpn-subscription call cluster-helper over mTLS (`createMtlsServer`). Do not
 * merge it with the public server.
 */
export function createInternalServer({
    obsidianSyncApi, isReady,
}: {
    obsidianSyncApi: Pick<ObsidianSyncApi, 'getMilestones' | 'addJobSearchRecommendations'>;
    isReady: () => boolean;
}) {
    const server = createHealthServer({
        Fastify,
        logger,
    });

    server.get('/health/ready', (_request, reply) => {
        if (!isReady()) {
            reply.code(503).send({ status: 'not-ready' });

            return;
        }

        reply.code(200).send({ status: 'ready' });
    });

    registerSendTelegramMessageRoute(server);

    // Called once a day by the n8n `daily-overview` workflow. A GET with a side effect, so
    // that the scheduler needs no body; it is safe only because this port is internal.
    server.get<{ Querystring: { date?: string } }>('/send-daily-overview', async (request, reply) => {
        try {
            const { messageId, text } = await sendDailyOverview(obsidianSyncApi, request.query.date);

            logger.info({
                messageId,
                text,
            }, '✅ Daily overview sent');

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

    // Called by the n8n `job-search-round` workflow once a round has ended.
    registerJobSearchRoundReportRoute(server, {
        sendTelegramMessage: (text) => sendTelegramMessage({
            text,
            chatId: JOB_SEARCH_FRAMEWORK_CHAT_ID,
            token: TG_TOKEN_SENAEV_COM_BOT,
        }),
        addToRecommendationsLog: (report) => obsidianSyncApi.addJobSearchRecommendations(report),
    });

    return server;
}
