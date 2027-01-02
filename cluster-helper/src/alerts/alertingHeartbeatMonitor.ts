import { formatUtcDateTime } from 'senaev-utils/src/utils/Date/formatUtcDateTime/formatUtcDateTime';
import { deepEqual } from 'senaev-utils/src/utils/Object/deepEqual/deepEqual';
import { combineIntoValueSignal } from 'senaev-utils/src/utils/ValueSignal/combineIntoValueSignal/combineIntoValueSignal';
import { ValueSignal } from 'senaev-utils/src/utils/ValueSignal/ValueSignal';
import { escapeTelegramMarkdown, telegramBold } from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';

import { logger } from '../logger';

import type { ReportedOutage } from './outageReport';

/**
 * Dead man's switch for the alerting stack. vmagent, VMSingle, vmalert and Alertmanager all run on
 * one node, so when it is down no alert can fire. Alertmanager sends the always-firing
 * `alerting-heartbeat` alert here about once a minute; this monitor, which runs on another node,
 * reports to Telegram when the heartbeats stop and again when they come back.
 *
 * What the chat was told is saved, so a restart of cluster-helper during an outage does not lose
 * the recovery message: after the restart the first heartbeat reports that alerting is back.
 */
export const ALERTING_HEARTBEAT_TIMEOUT_MS = 5 * 60_000;
export const ALERTING_HEARTBEAT_CHECK_INTERVAL_MS = 30_000;

const LINE_BREAK = '  \n';

type AlertingHeartbeatMonitorOptions = {
    /** Sends a Telegram Markdown message. A rejected promise means the message was not sent. */
    notify: (markdown: string) => Promise<void>;
    /** What the chat was told, kept across restarts. */
    outageReport: ValueSignal<ReportedOutage | null>;
};

export type AlertingHeartbeatMonitor = {
    recordHeartbeat: () => void;
    /** Checks the heartbeat every {@link ALERTING_HEARTBEAT_CHECK_INTERVAL_MS}. */
    start: () => void;
    stop: () => void;
};

function formatTime(timeMs: number): string {
    return `${formatUtcDateTime(new Date(timeMs))} UTC`;
}

export function formatDurationMinutes(durationMs: number): string {
    const roundResult = Math.round(durationMs / 60_000);
    const totalMinutes = Math.max(1, roundResult);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;

    if (hours === 0) {
        return `${minutes} min`;
    }

    if (minutes === 0) {
        return `${hours} h`;
    }

    return `${hours} h ${minutes} min`;
}

type PendingReport =
    | { type: 'down'; silentSince: number }
    | { type: 'recovered'; silentSince: number; recoveredAt: number }
    | null;

export function createAlertingHeartbeatMonitor({
    notify, outageReport,
}: AlertingHeartbeatMonitorOptions): AlertingHeartbeatMonitor {
    // The start counts as a heartbeat: after a restart, wait a full timeout before judging.
    const startedAt = Date.now();
    const lastHeartbeatAt = new ValueSignal<number | null>(null);
    const isDown = new ValueSignal(false);
    let checkTimer: NodeJS.Timeout | undefined;

    // A heartbeat is required for the recovery: the start of this process counts as one for the
    // timeout, but it does not prove that alerting works again.
    const { valueSignal: pendingReport } = combineIntoValueSignal(
        [
            isDown,
            lastHeartbeatAt,
            outageReport,
        ],
        (down, heartbeatAt, reportedOutage): PendingReport => {
            if (down && reportedOutage === null) {
                return {
                    type: 'down',
                    silentSince: heartbeatAt ?? startedAt,
                };
            }

            if (!down && reportedOutage !== null && heartbeatAt !== null) {
                return {
                    type: 'recovered',
                    silentSince: reportedOutage.silentSince,
                    recoveredAt: heartbeatAt,
                };
            }

            return null;
        },
        deepEqual
    );

    function updateIsDown(): void {
        const silentSince = lastHeartbeatAt.getValue() ?? startedAt;

        isDown.dispatch(Date.now() - silentSince >= ALERTING_HEARTBEAT_TIMEOUT_MS);
    }

    function formatDownMessage(silentSince: number): string {
        const heartbeatAt = lastHeartbeatAt.getValue();
        const since = heartbeatAt === null
            ? `no heartbeat since cluster-helper started at ${formatTime(startedAt)}`
            : `the last heartbeat was at ${formatTime(heartbeatAt)}`;

        return [
            `🚨 ${telegramBold('Alerting is down')}`,
            escapeTelegramMarkdown(`No heartbeat from Alertmanager for ${formatDurationMinutes(Date.now() - silentSince)}: ${since}.`),
            escapeTelegramMarkdown('Alerts are not evaluated or delivered. Check senaev-madrid and the telemetry pods: vmagent, VMSingle, vmalert, Alertmanager.'),
        ].join(LINE_BREAK);
    }

    function formatRecoveredMessage(silentSince: number, recoveredAt: number): string {
        return [
            `✅ ${telegramBold('Alerting recovered')}`,
            escapeTelegramMarkdown(`Heartbeats are back after ${formatDurationMinutes(recoveredAt - silentSince)} without them.`),
        ].join(LINE_BREAK);
    }

    pendingReport.subscribe((report) => {
        if (report === null) {
            return;
        }

        const markdown = report.type === 'down'
            ? formatDownMessage(report.silentSince)
            : formatRecoveredMessage(report.silentSince, report.recoveredAt);

        outageReport.dispatch(report.type === 'down' ? { silentSince: report.silentSince } : null);

        notify(markdown).catch((error: unknown) => {
            logger.error(error, '❌ Failed to send the alerting heartbeat status to Telegram');
        });
        logger.info({ type: report.type }, 'Alerting heartbeat status reported to Telegram');
    });

    function recordHeartbeat(): void {
        const receivedAt = Date.now();

        lastHeartbeatAt.dispatch(receivedAt);
        updateIsDown();
    }

    function start(): void {
        if (checkTimer !== undefined) {
            return;
        }

        checkTimer = setInterval(() => {
            updateIsDown();
        }, ALERTING_HEARTBEAT_CHECK_INTERVAL_MS);
        logger.info('✅ Alerting heartbeat monitor started');
    }

    function stop(): void {
        clearInterval(checkTimer);
        checkTimer = undefined;
    }

    return {
        recordHeartbeat,
        start,
        stop,
    };
}
