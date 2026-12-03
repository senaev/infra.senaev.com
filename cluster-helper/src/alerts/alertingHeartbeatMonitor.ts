import { formatUtcDateTime } from 'senaev-utils/src/utils/Date/formatUtcDateTime/formatUtcDateTime';
import { deepEqual } from 'senaev-utils/src/utils/Object/deepEqual/deepEqual';
import { combineSignalsIntoNewOne } from 'senaev-utils/src/utils/Signal/combineSignalsIntoNewOne/combineSignalsIntoNewOne';
import { Signal } from 'senaev-utils/src/utils/Signal/Signal';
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
    outageReport: Signal<ReportedOutage | null>;
};

export type AlertingHeartbeatMonitor = {
    recordHeartbeat: () => Promise<void>;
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

    return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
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
    const lastHeartbeatAt = new Signal<number | null>(null);
    const isDown = new Signal(false);
    let sendingPromise: Promise<void> | null = null;
    let checkTimer: NodeJS.Timeout | undefined;

    // A heartbeat is required for the recovery: the start of this process counts as one for the
    // timeout, but it does not prove that alerting works again.
    const { signal: pendingReport } = combineSignalsIntoNewOne(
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

    async function trySend(markdown: string): Promise<boolean> {
        try {
            await notify(markdown);

            return true;
        } catch (error) {
            logger.error(error, '❌ Failed to send the alerting heartbeat status to Telegram, will retry');

            return false;
        }
    }

    /**
     * Sends the pending report. One send at a time; after each send the report is read again,
     * because a heartbeat can arrive or stop meanwhile. A failed send leaves the report pending,
     * and the next check or heartbeat retries it.
     */
    async function sendPendingReports(): Promise<void> {
        for (;;) {
            const report = pendingReport.getValue();

            if (report === null) {
                return;
            }

            const markdown = report.type === 'down'
                ? formatDownMessage(report.silentSince)
                : formatRecoveredMessage(report.silentSince, report.recoveredAt);

            if (!await trySend(markdown)) {
                return;
            }

            if (report.type === 'down') {
                outageReport.dispatch({ silentSince: report.silentSince });
                logger.warn({ lastHeartbeatAt: lastHeartbeatAt.getValue() }, '🚨 Alerting heartbeat lost, reported to Telegram');
            } else {
                outageReport.dispatch(null);
                logger.info('✅ Alerting heartbeat is back, reported to Telegram');
            }
        }
    }

    function reconcile(): void {
        if (sendingPromise !== null) {
            return;
        }

        sendingPromise = sendPendingReports().finally(() => {
            sendingPromise = null;
        });
    }

    pendingReport.subscribe(reconcile);

    async function recordHeartbeat(): Promise<void> {
        const sendingBefore = sendingPromise;
        const receivedAt = Date.now();

        lastHeartbeatAt.dispatch(receivedAt);
        updateIsDown();

        // Waits only for a send that this heartbeat started, never for one that was already running.
        if (sendingPromise !== null && sendingPromise !== sendingBefore) {
            await sendingPromise;
        }
    }

    function start(): void {
        if (checkTimer !== undefined) {
            return;
        }

        checkTimer = setInterval(() => {
            updateIsDown();
            reconcile();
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
