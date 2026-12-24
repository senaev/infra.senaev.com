import {
    escapeTelegramMarkdown,
    telegramBold,
    telegramCode,
    telegramExpandableBlockquote,
    telegramLink,
} from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';
import { sendTelegramMessage } from 'senaev-utils/src/utils/TelegramApi/sendTelegramMessage';
import { formatUtcDateTime } from 'senaev-utils/src/utils/Date/formatUtcDateTime/formatUtcDateTime';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { isString } from 'senaev-utils/src/utils/String/isString';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';

import { TG_CLUSTER_CHAT_ID, TG_TOKEN_SENAEV_COM_BOT } from '../env';
import { logger } from '../logger';

function formatDate(dateString: string): string {
    return formatUtcDateTime(new Date(dateString), { withSeconds: true });
}

function isUnsetAlertEnd(dateString: string): boolean {
    const date = new Date(dateString);

    const time = date.getTime();

    return Number.isNaN(time) || date.getUTCFullYear() <= 1;
}

function formatAlertTimeRange(startsAt: string, endsAt: string): string {
    const formattedStart = formatDate(startsAt);

    if (isUnsetAlertEnd(endsAt)) {
        return formattedStart;
    }

    return `${formattedStart} - ${formatDate(endsAt)}`;
}

function normalizeGrafanaUrl(urlString: string): string {
    const url = new URL(urlString);
    const normalizedSearchParams = new URLSearchParams();

    for (const [
        key,
        value,
    ] of url.searchParams.entries()) {
        normalizedSearchParams.append(key, value);
    }

    url.search = normalizedSearchParams.toString();

    return url.toString();
}

const ALERT_STATUSES = {
    firing: '🔴',
    resolved: '🟢',
} as const;

const ALERT_SEVERITIES = {
    info: 'ℹ️',
    warning: '⚠️',
    critical: '🚨',
} as const;

const TELEGRAM_LINE_BREAK = '  \n';

function getStringField(record: object, key: string): string | null {
    const value = (record as JsonObject)[key];

    return isString(value) && value !== '' ? value : null;
}

/** One `Name: value` line, or null when the alert has no such value. */
function formatField(name: string, value: string | null, { code = false }: { code?: boolean } = {}): string | null {
    if (value === null) {
        return null;
    }

    return `${telegramBold(`${name}:`)} ${code ? telegramCode(value) : escapeTelegramMarkdown(value)}`;
}

type AlertItem = {
    message: string;
};

export function handleAlertmanagerWebhookInternal(requestBody: unknown): AlertItem[] {
    logger.info('👉 Processing Alertmanager webhook');

    if (typeof requestBody !== 'object' || requestBody === null) {
        throw new Error(`❌ Received Alertmanager webhook with invalid body=[${requestBody}]`);
    }

    const { alerts } = requestBody as JsonObject;

    if (!Array.isArray(alerts)) {
        throw new Error(`❌ Received Alertmanager webhook with invalid alerts=[${alerts}]`);
    }

    if (alerts.length === 0) {
        throw new Error('❌ Received Alertmanager webhook with no alerts');
    }

    const items: AlertItem[] = [];

    for (const alert of alerts) {
        const {
            status, startsAt, endsAt, labels, annotations, generatorURL,
        } = alert;

        if (typeof annotations !== 'object' || annotations === null) {
            throw new Error(`❌ Received Alertmanager webhook with invalid alert annotations=[${annotations}]`);
        }

        const statusEmoji = ALERT_STATUSES[status as keyof typeof ALERT_STATUSES];

        if (!statusEmoji) {
            throw new Error(`❌ Received Alertmanager webhook with invalid alert status=[${status}]`);
        }

        if (!isString(startsAt) || !isString(endsAt)) {
            throw new Error(`❌ Received Alertmanager webhook with invalid alert startsAt=[${startsAt}] or endsAt=[${endsAt}]`);
        }

        if (!isString(generatorURL)) {
            throw new Error(`❌ Received Alertmanager webhook with invalid alert generatorURL=[${generatorURL}]`);
        }

        if (typeof labels !== 'object' || labels === null) {
            throw new Error(`❌ Received Alertmanager webhook with invalid alert labels=[${labels}]`);
        }

        const { severity, alertname } = labels as JsonObject;

        if (!isString(alertname)) {
            throw new Error(`❌ Received Alertmanager webhook with invalid alertname label=[${alertname}]`);
        }

        // Not `status`: Datadog reads that attribute as the log level, and maps `firing` to emergency.
        logger.info({
            alertname,
            alertStatus: status,
        }, '👉 Processing alert');

        const severityEmoji = ALERT_SEVERITIES[severity as keyof typeof ALERT_SEVERITIES] ?? '';

        const normalizedGeneratorUrl = normalizeGrafanaUrl(generatorURL);
        const stringField = getStringField(labels, 'node');
        const stringField2 = getStringField(annotations, 'summary');
        const stringField3 = getStringField(annotations, 'description');
        const alertTimeRange = formatAlertTimeRange(startsAt, endsAt);
        const stringField4 = getStringField(labels, 'job');
        const stringField5 = getStringField(labels, 'pod');
        const fieldLines = [
            formatField('VPS', stringField, { code: true }),
            formatField('Summary', stringField2),
            formatField('Description', stringField3),
            formatField('Time', alertTimeRange),
            formatField('Job', stringField4, { code: true }),
            formatField('Pod', stringField5, { code: true }),
        ].filter((line) => line !== null);
        const lines = [
            `${statusEmoji}${severityEmoji} ${telegramBold(alertname)} ${telegramLink({
                text: '🔗',
                url: normalizedGeneratorUrl,
            })}`,
            ...fieldLines,
        ];
        const parts = JSON.stringify(alert, null, 2).split('\n');
        const message = [
            // Telegram Markdown joins lines that end with a plain newline; two spaces make a line break.
            lines.join(TELEGRAM_LINE_BREAK),
            telegramExpandableBlockquote(parts),
        ].join('\n\n');

        items.push({ message });
    }

    return items;
}

export async function handleAlertmanagerWebhook(requestBody: unknown): Promise<void> {
    try {
        const items = handleAlertmanagerWebhookInternal(requestBody);

        for (const { message } of items) {
            logger.info('👉 Sending alert to Telegram');
            await sendTelegramMessage({
                chatId: TG_CLUSTER_CHAT_ID,
                text: message,
                token: TG_TOKEN_SENAEV_COM_BOT,
            });
            logger.info('✅ Alert sent to Telegram');
        }
    } catch (err) {
        logger.error(err, '❌ Error handling Alertmanager webhook');

        logger.info('👉 Sending error to Telegram');
        const stringifyUnknownErrorResult = stringifyUnknownError(err);

        await sendTelegramMessage({
            text: `❌ Error handling Alertmanager webhook:\n${escapeTelegramMarkdown(stringifyUnknownErrorResult)}\n\nReceived body:\n${escapeTelegramMarkdown(JSON.stringify(requestBody) ?? 'undefined')}`,
            token: TG_TOKEN_SENAEV_COM_BOT,
            chatId: TG_CLUSTER_CHAT_ID,
        });
        logger.info('✅ Error sent to Telegram');
    }
}
