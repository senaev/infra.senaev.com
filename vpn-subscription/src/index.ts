import { createHash } from 'node:crypto';

import Fastify, {
    type FastifyPluginAsync, type FastifyReply, type FastifyRequest,
} from 'fastify';
import { createMtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import { watchTlsCredentials } from 'senaev-utils/src/utils/mtls/watchTlsCredentials';
import { createShutdownController } from 'senaev-utils/src/utils/process/createShutdownController';
import {
    telegramBold, telegramCode, escapeTelegramMarkdown,
} from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';
import { isFunction } from 'senaev-utils/src/utils/Function/isFunction';
import { isString } from 'senaev-utils/src/utils/String/isString';

import { type ClusterHelperTelegramApi, createClusterHelperTelegramApi } from './clusterHelperTelegramApi';
import { createMtlsServer } from './createMtlsServer';
import { logger } from './logger';
import {
    MTLS_PORT,
    PORT,
    SUBSCRIPTION_ENTRIES,
    VPN_SUBSCRIPTION_CHAT,
    VPN_SUBSCRIPTION_CHAT_ID,
    VPN_SUBSCRIPTION_SECRET,
    XRAY_REALITY_PUBLIC_KEY,
    XRAY_USER_UUID,
} from './env';
import { renderInstructionsPage } from './renderInstructionsPage';
import { logController, logServerError } from './requestLogging';

// The host must match the DNS name in cluster-helper's certificate.
const CLUSTER_HELPER_ORIGIN = 'https://cluster-helper.senaev-com.svc.cluster.local:8443';

const TITLE = 'Senaev🔐VPN';
const ANNOUNCEMENTS = [
    '🚀 Обязательно добавляйтесь в чат телеги.',
    '❌ Торренты качать нельзя.',
    '🐅 VPN только для своих.',
];
const announcement = ANNOUNCEMENTS.join(' ');
const subscriptionUrl = `https://vpn-subscription.senaev.com/${VPN_SUBSCRIPTION_SECRET}`;

const server = Fastify({
    loggerInstance: logger,
    logController,
});

server.setErrorHandler(logServerError);

// Set in main() before the server listens, so a request always finds it.
let clusterHelperTelegramApi: ClusterHelperTelegramApi | undefined;

const macroValues: Record<string, string> = {
    XRAY_REALITY_PUBLIC_KEY,
    XRAY_USER_UUID,
};

function deriveUuid(baseValue: string, seed: string): string {
    const derivedSeed = createHash('sha256')
        .update(`${baseValue}:${seed}`)
        .digest('hex')
        .substring(0, 32);

    return `${derivedSeed.substr(0, 8)}-${derivedSeed.substr(8, 4)}-${derivedSeed.substr(12, 4)}-${derivedSeed.substr(16, 4)}-${derivedSeed.substr(20)}`;
}

function replaceMacros(value: string): string {
    return value.replaceAll(
        /\{([A-Z0-9_]+)(?::([^}]*))?\}/g,
        (match, macroName: string, seed: string | undefined) => {
            if (macroName === 'XRAY_USER_UUID') {
                if (seed === undefined) {
                    throw new Error(`Missing seed for macro: ${match}`);
                }

                return deriveUuid(XRAY_USER_UUID, seed);
            }

            const replacement = macroValues[macroName];

            if (replacement === undefined) {
                throw new Error(`Unsupported macro: ${match}`);
            }

            return replacement;
        }
    );
}

function withName(link: string, name: string): string {
    const [baseLink] = link.split('#', 1);

    return `${baseLink}#${encodeURIComponent(name)}`;
}

function isVpnUserAgent(userAgent: string): boolean {
    // HiddifyNext/4.0.0 (ios) like ClashMeta v2ray sing-box
    if (userAgent.includes('HiddifyNext/')) {
        return true;
    }

    // Happ/4.5.0/ios CFNetwork/3860.400.51 Darwin/25.3.0
    if (userAgent.includes('Happ/')) {
        return true;
    }

    return false;
}

function toBase64HeaderValue(value: string): string {
    return `base64:${Buffer.from(value, 'utf8').toString('base64')}`;
}

function getClosestBirthday(): string {
    const now = new Date();
    const year = now.getUTCFullYear();
    const januaryTenthThisYear = Date.UTC(year, 0, 10, 0, 0, 0);

    if (now.getTime() < januaryTenthThisYear) {
        const wholeValue = Math.floor(januaryTenthThisYear / 1000);

        return String(wholeValue);
    }

    const wholeValue2 = Math.floor(Date.UTC(year + 1, 0, 10, 0, 0, 0) / 1000);

    return String(wholeValue2);
}

let configRequestsCount = 0;
let htmlRequestsCount = 0;

type HeaderValue = string | (() => string);

// https://www.happ.su/main/dev-docs/app-management
const HAPP_SUBSCRIPTION_HEADERS: Record<string, HeaderValue> = {
    'profile-title': toBase64HeaderValue(TITLE),
    'socks-auth-mode': 'auto',
    'http-auth-mode': 'auto',
    'profile-update-interval': '12',
    'profile-web-page-url': subscriptionUrl,
    'subscription-refill-date': getClosestBirthday,
    'subscription-userinfo': () =>
        `upload=${htmlRequestsCount}; download=${configRequestsCount}; total=0; expire=${getClosestBirthday()}`,
    'support-url': VPN_SUBSCRIPTION_CHAT,
    announce: toBase64HeaderValue(announcement),
};

const subscriptionBody = `${SUBSCRIPTION_ENTRIES.map((entry) => {
    const replaceMacrosResult = replaceMacros(entry.link);

    return withName(replaceMacrosResult, entry.name);
}).join('\n')}\n`;

function validateSecret(secret: string, reply: FastifyReply) {
    if (secret !== VPN_SUBSCRIPTION_SECRET) {
        reply.code(403).type('text/plain; charset=utf-8').send('❌ Forbidden');

        return false;
    }

    return true;
}

function getClientIpAddress(
    headers: Record<string, string | string[] | undefined>,
    ip: string
): string {
    const forwardedFor = headers['x-forwarded-for'];
    const forwardedForValue = Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor;
    const forwardedIp = forwardedForValue?.split(',')[0]?.trim();

    if (forwardedIp) {
        return forwardedIp;
    }

    return ip;
}

type SecretRequest = FastifyRequest<{ Params: { secret: string } }>;

function getSubscription(request: SecretRequest, reply: FastifyReply) {
    if (!validateSecret(request.params.secret, reply)) {
        return reply;
    }

    const userAgent = request.headers['user-agent'] ?? '';

    const isVpnApp = isVpnUserAgent(userAgent);

    if (isVpnApp) {
        configRequestsCount++;
        Object.entries(HAPP_SUBSCRIPTION_HEADERS).forEach(([
            header,
            value,
        ]) => {
            reply.header(header, isFunction(value) ? value() : value);
        });

        return reply
            .header('Cache-Control', 'no-store')
            .type('text/plain; charset=utf-8')
            .send(subscriptionBody);
    }

    htmlRequestsCount++;

    const htmlReply = reply
        .header('Cache-Control', 'no-store')
        .type('text/html; charset=utf-8');
    const html = renderInstructionsPage({
        title: TITLE,
        subscriptionUrl,
        announcements: ANNOUNCEMENTS,
        telegramChatUrl: VPN_SUBSCRIPTION_CHAT,
    });

    return htmlReply.send(html);
}

async function postErrorReport(request: SecretRequest, reply: FastifyReply) {
    if (!validateSecret(request.params.secret, reply)) {
        return reply;
    }

    const { body } = request;

    if (!body || typeof body !== 'object') {
        return reply
            .code(400)
            .type('application/json; charset=utf-8')
            .send({
                status: 'error',
                message: 'Invalid request body',
            });
    }

    const { message } = body as { message?: unknown };

    if (!message || !isString(message)) {
        return reply.code(400).type('application/json; charset=utf-8').send({
            status: 'error',
            message: 'Missing or invalid \'message\' field in request body',
        });
    }

    const senderIpAddress = getClientIpAddress(request.headers, request.ip);
    const userAgent = Array.isArray(request.headers['user-agent'])
        ? request.headers['user-agent'].join(', ')
        : (request.headers['user-agent'] ?? 'unknown');
    const telegramMessage = [
        `⚠️ ${telegramBold('Новое сообщение об ошибке')}`,
        `🛰️ ${telegramBold('IP:')} ${telegramCode(senderIpAddress)}`,
        `🧭 ${telegramBold('User-Agent:')} ${telegramCode(userAgent)}`,
        '',
        '---',
        '',
        escapeTelegramMarkdown(message),
    ].join('\n');

    if (!clusterHelperTelegramApi) {
        throw new Error('The cluster-helper client is not started');
    }

    const clusterHelperResponse = await clusterHelperTelegramApi.sendMessage({
        chatId: String(VPN_SUBSCRIPTION_CHAT_ID),
        text: telegramMessage,
    });

    if (!clusterHelperResponse.ok) {
        logger.error({ status: clusterHelperResponse.status }, '❌ Cannot send the error report to Telegram');

        return reply.code(500).type('application/json; charset=utf-8').send({
            status: 'error',
            message: 'Cannot send Telegram message',
        });
    }

    return reply.type('application/json; charset=utf-8').send({ status: 'ok' });
}

// Registered on two listeners while Traefik moves to mTLS: the plain `server` and the mTLS server.
const subscriptionRoutes: FastifyPluginAsync = (scope) => {
    scope.get('/:secret', getSubscription);
    scope.post('/:secret', postErrorReport);

    return Promise.resolve();
};

async function main(): Promise<void> {
    const subscribeShutdown = createShutdownController(
        process,
        (error) => logger.error(error, '❌ Failed to close a part of the service')
    );
    const certificates = await watchTlsCredentials({ logger });

    subscribeShutdown(() => certificates.stop());

    const clusterHelperClient = createMtlsClient({
        origin: CLUSTER_HELPER_ORIGIN,
        credentials: certificates.credentials,
    });

    subscribeShutdown(() => clusterHelperClient.close());

    clusterHelperTelegramApi = createClusterHelperTelegramApi(clusterHelperClient);

    await server.register(subscriptionRoutes);

    const mtlsServer = await createMtlsServer({
        credentials: certificates.credentials,
        routes: subscriptionRoutes,
    });

    subscribeShutdown(async () => {
        await Promise.all([
            server.close(),
            mtlsServer.close(),
        ]);
    });

    await server.listen({
        port: PORT,
        host: '0.0.0.0',
    });
    logger.info(`✅ VPN subscription server listening on port=${PORT}`);

    await mtlsServer.listen({
        port: MTLS_PORT,
        host: '0.0.0.0',
    });
    logger.info(`✅ VPN subscription mTLS server listening on port=${MTLS_PORT}`);
}

main().catch((error: unknown) => {
    logger.error(error, '❌ Failed to start server');
    process.exit(1);
});
