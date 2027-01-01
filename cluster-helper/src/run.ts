import { randomBytes } from 'node:crypto';

import { createNodeShellApi } from 'senaev-utils/src/nodeShell/nodeShellApi';
import { OBSIDIAN_SYNC } from 'senaev-utils/src/utils/mtls/MTLS_CLIENTS';
import { createMtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import { getMtlsUrl } from 'senaev-utils/src/utils/mtls/mtlsName';
import { watchTlsCredentials } from 'senaev-utils/src/utils/mtls/watchTlsCredentials';
import { createShutdownController } from 'senaev-utils/src/utils/process/createShutdownController';
import { callTelegramApi } from 'senaev-utils/src/utils/TelegramApi/callTelegramApi';
import { getCurrentTelegramBotInfo } from 'senaev-utils/src/utils/TelegramApi/getCurrentTelegramBotInfo';
import { sendTelegramEditableMessage } from 'senaev-utils/src/utils/TelegramApi/sendTelegramEditableMessage';
import { sendTelegramMessage } from 'senaev-utils/src/utils/TelegramApi/sendTelegramMessage';
import type { PromptReasoningEffort } from 'senaev-utils/src/promptApi/promptApiContract';
import { DIARY_TRACKING_DEFAULT_PERSON } from 'senaev-utils/src/obsidianDailyNotes/diaryTrackingSettings';

import { createSendChatMessage } from './agentChat/chatMessageApi';
import { createAlertingHeartbeatMonitor } from './alerts/alertingHeartbeatMonitor';
import { createOutageReport } from './alerts/outageReport';
import { createCodeToolsApi } from './codeToolsApi';
import { createInternalServer } from './createInternalServer';
import { createMtlsServer } from './createMtlsServer';
import { createDiaryTrackingItemsChat } from './diaryTrackingItems/diaryTrackingItemsChat';
import { createDiaryTrackingItemsReminder } from './diaryTrackingItems/diaryTrackingItemsReminder';
import {
    createPublicRoutes, TELEGRAM_WEBHOOK_PATH,
} from './createPublicRoutes';
import {
    API_DOMAIN,
    DIARY_TRACKING_SENAEV_CHAT_ID,
    FAMILY_CALENDAR_ID,
    FAMILY_CALENDAR_SERVICE_ACCOUNT_KEY,
    JOB_SEARCH_FRAMEWORK_CHAT_ID,
    MEDIA_WORKSPACES,
    TG_CLUSTER_CHAT_ID,
    TG_SENAEV_COM_BOT_DIRECT_MESSAGE_WITH_OWNER_CHAT_ID,
    TG_TOKEN_SENAEV_COM_BOT,
} from './env';
import { createFamilyCalendarWatcher } from './familyCalendar/familyCalendarWatcher';
import { FAMILY_CALENDAR_WEBHOOK_PATH } from './familyCalendar/familyCalendarWebhook';
import { createGoogleCalendarApi } from './familyCalendar/googleCalendarApi';
import { createJobSearchRound } from './jobSearchRound/jobSearchRound';
import { OPENROUTER_PROVIDER } from './llm/llmProviders';
import { createPromptApiLlmProvider, PROMPT_API_RESPONSE_TIMEOUT_MS } from './llm/promptApiLlmProvider';
import { logger } from './logger';
import { createMediaServerHelperApi } from './mediaServerHelperApi';
import {
    CLAUDE_CODE, CODE_TOOLS, CODEX, getMediaServerHelperMtlsName, NODE_SHELL, TRANSCRIBER,
} from './MTLS_SERVERS';
import { checkNodeCommand } from './nodeShell/checkNodeCommand';
import { NodeCommandRequests } from './nodeShell/nodeCommandRequests';
import { createObsidianSyncApi } from './obsidianSyncApi';
import { logStartupStep } from './startupTimer';
import { createTranscriberApi } from './transcriberApi';

const HOST = '0.0.0.0';

// Two listeners in one process, and they must stay separate.
//
// INTERNAL_PORT is reachable only from inside the cluster: no ingress points at it. Only the
// kubelet uses it, for the health checks.
// MTLS_PORT accepts only services with a certificate of the internal CA, and only the services
// in `ALLOWED_CALLERS` (MTLS_CLIENTS.ts) may call its routes. Traefik reaches the public routes
// here too, with its own certificate.
const INTERNAL_PORT = 80;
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
    const createServiceClient = (mtlsName: string, responseTimeoutMs: number | undefined) => {
        const client = createMtlsClient({
            origin: getMtlsUrl(mtlsName),
            credentials: certificates.credentials,
            responseTimeoutMs,
        });

        subscribeShutdown(() => client.close());

        return client;
    };
    const obsidianSyncClient = createServiceClient(OBSIDIAN_SYNC, undefined);
    const obsidianSyncApi = createObsidianSyncApi(obsidianSyncClient);
    const codeToolsClient = createServiceClient(CODE_TOOLS, undefined);
    const codeToolsApi = createCodeToolsApi(codeToolsClient);
    const transcriberClient = createServiceClient(TRANSCRIBER, undefined);
    const transcriberApi = createTranscriberApi(transcriberClient);
    const mediaWorkspaces = MEDIA_WORKSPACES.map((workspace) => {
        const mtlsName = getMediaServerHelperMtlsName(workspace.name);
        const client = createServiceClient(mtlsName, undefined);

        return {
            ...workspace,
            mediaServerHelperApi: createMediaServerHelperApi(client),
        };
    });
    const nodeShellClient = createServiceClient(NODE_SHELL, undefined);
    // They answer only when the prompt ends, which can take up to an hour.
    const claudeCodeClient = createServiceClient(CLAUDE_CODE, PROMPT_API_RESPONSE_TIMEOUT_MS);
    const codexClient = createServiceClient(CODEX, PROMPT_API_RESPONSE_TIMEOUT_MS);
    // One name for each agent in every provider list, so one log query finds all its calls.
    const claudeCode = (model: string, reasoningEffort: PromptReasoningEffort | undefined) => createPromptApiLlmProvider({
        name: 'Claude Code',
        client: claudeCodeClient,
        model,
        reasoningEffort,
    });
    const codex = (model: string, reasoningEffort: PromptReasoningEffort | undefined) => createPromptApiLlmProvider({
        name: 'Codex',
        client: codexClient,
        model,
        reasoningEffort,
    });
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
        // Strong models that read the shell closely; the input is short, so low effort is fast enough.
        checkCommand: (request) => checkNodeCommand({
            providers: [
                codex('gpt-6.2-sol', 'low'),
                claudeCode('sonnet', 'low'),
            ],
            request,
        }),
        logger,
    });

    logStartupStep('mTLS clients started');

    const botUser = await getCurrentTelegramBotInfo(TG_TOKEN_SENAEV_COM_BOT);

    logger.info({ botUser }, '✅ Bot user');
    logStartupStep('bot info fetched');

    const diaryTrackingItemsChat = createDiaryTrackingItemsChat({
        chatId: DIARY_TRACKING_SENAEV_CHAT_ID,
        token: TG_TOKEN_SENAEV_COM_BOT,
    });
    const diaryTrackingItemsReminder = createDiaryTrackingItemsReminder({
        person: DIARY_TRACKING_DEFAULT_PERSON,
        vault: obsidianSyncApi,
        chat: diaryTrackingItemsChat,
    });
    const familyCalendarWebhookToken = randomBytes(32).toString('hex');
    const familyCalendarApi = createGoogleCalendarApi({
        serviceAccountKey: FAMILY_CALENDAR_SERVICE_ACCOUNT_KEY,
        calendarId: FAMILY_CALENDAR_ID,
    });
    const familyCalendarWatcher = createFamilyCalendarWatcher({
        api: familyCalendarApi,
        webhookUrl: `https://${API_DOMAIN}${FAMILY_CALENDAR_WEBHOOK_PATH}`,
        webhookToken: familyCalendarWebhookToken,
    });

    subscribeShutdown(() => familyCalendarWatcher.stop());

    const webhookSecretToken = randomBytes(32).toString('hex');
    const publicRoutes = createPublicRoutes({
        familyCalendarApi,
        familyCalendarWatcher,
        familyCalendarWebhookToken,
        obsidianSyncApi,
        codeToolsApi,
        transcriberApi,
        mediaWorkspaces,
        nodeCommandRequests,
        diaryTrackingItemsReminder,
        agentChatSenders: {
            claude: createSendChatMessage(claudeCodeClient),
            codex: createSendChatMessage(codexClient),
        },
        botUser,
        webhookSecretToken,
        // Fast and cheap models first; each next provider answers when the one before fails,
        // is busy or runs out of time.
        trickyDadLlmProviders: [
            codex('gpt-6-luna', 'low'),
            claudeCode('haiku', 'low'),
            OPENROUTER_PROVIDER,
        ],
    });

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

    const jobSearchRound = createJobSearchRound({
        // Advanced models with their default reasoning effort; Codex answers when Claude Code fails.
        providers: [
            claudeCode('opus', undefined),
            codex('gpt-6.2-sol', undefined),
        ],
        targets: {
            sendTelegramMessage: (text) => sendTelegramMessage({
                text,
                chatId: JOB_SEARCH_FRAMEWORK_CHAT_ID,
                token: TG_TOKEN_SENAEV_COM_BOT,
            }),
            addToRecommendationsLog: (report) => obsidianSyncApi.addJobSearchRecommendations(report),
        },
        notify: (text) => sendTelegramMessage({
            chatId: TG_CLUSTER_CHAT_ID,
            text,
            token: TG_TOKEN_SENAEV_COM_BOT,
        }),
    });
    const internalServer = createInternalServer({ isReady: () => isReady });
    const mtlsServer = await createMtlsServer({
        credentials: certificates.credentials,
        alertingHeartbeatMonitor,
        obsidianSyncApi,
        familyCalendarApi,
        jobSearchRound,
        diaryTrackingItemsReminders: [diaryTrackingItemsReminder],
        publicRoutes,
    });

    logStartupStep('mtls routes registered');

    subscribeShutdown(async () => {
        // Wait for every server, also after one fails: the client closes next and the others may still serve requests.
        const results = await Promise.allSettled([
            internalServer.close(),
            mtlsServer.close(),
        ]);
        const errors = results.flatMap((result) => result.status === 'rejected' ? [result.reason] : []);

        if (errors.length) {
            throw new AggregateError(errors, 'Failed to close a server');
        }
    });
    // Before the servers and the clients close: it reports the stopped round to Telegram.
    subscribeShutdown(() => jobSearchRound.stop());

    alertingHeartbeatMonitor.start();

    await internalServer.listen({
        port: INTERNAL_PORT,
        host: HOST,
    });
    logger.info({ port: INTERNAL_PORT }, '✅ Internal server listening');
    logStartupStep('internal server listening');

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

    // After the servers listen: Google calls the webhook as soon as the channel is open.
    familyCalendarWatcher.start();
}
