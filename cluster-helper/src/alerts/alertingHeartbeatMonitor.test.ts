import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import {
    ALERTING_HEARTBEAT_CHECK_INTERVAL_MS,
    ALERTING_HEARTBEAT_TIMEOUT_MS,
    type AlertingHeartbeatMonitor,
    createAlertingHeartbeatMonitor,
    formatDurationMinutes,
} from './alertingHeartbeatMonitor';
import type { OutageReport, ReportedOutage } from './outageReport';

vi.mock('../logger', () => {
    return {
        logger: {
            info: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
        },
    };
});

const START = Date.UTC(2026, 10, 18, 18, 0);
const MINUTE = 60_000;

let monitor: AlertingHeartbeatMonitor;
let notify: ReturnType<typeof vi.fn<(markdown: string) => Promise<void>>>;
let outageReport: OutageReport;
let setOutage: ReturnType<typeof vi.fn<(outage: ReportedOutage | null) => Promise<void>>>;
let retrySave: ReturnType<typeof vi.fn<() => Promise<void>>>;

/** An outage report that keeps the outage in memory, as a report that has just read its file. */
function createOutageReportWith(outage: ReportedOutage | null): OutageReport {
    let current = outage;

    setOutage = vi.fn((newOutage: ReportedOutage | null) => {
        current = newOutage;

        return Promise.resolve();
    });
    retrySave = vi.fn(() => Promise.resolve());

    return {
        getOutage: () => current,
        setOutage,
        retrySave,
    };
}

/** Starts a monitor, as after a restart of the pod: `reportedOutage` is what the previous run saved. */
function startMonitor(reportedOutage: ReportedOutage | null): AlertingHeartbeatMonitor {
    outageReport = createOutageReportWith(reportedOutage);
    const newMonitor = createAlertingHeartbeatMonitor({
        notify,
        outageReport,
    });

    newMonitor.start();

    return newMonitor;
}

/** Moves the fake clock and runs the checks that fall due, with their sends. */
async function advance(ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
}

function getMessage(index: number): string {
    return notify.mock.calls[index]?.[0] ?? '';
}

beforeEach(() => {
    vi.useFakeTimers({ now: START });
    notify = vi.fn(async () => {});
    monitor = startMonitor(null);
});

afterEach(() => {
    monitor.stop();
    vi.useRealTimers();
});

describe('createAlertingHeartbeatMonitor', () => {
    it('stays quiet while heartbeats arrive', async () => {
        for (let i = 0; i < 10; i++) {
            await advance(MINUTE);
            await monitor.recordHeartbeat();
        }

        expect(notify).not.toHaveBeenCalled();
    });

    it('waits a full timeout after the start before judging', async () => {
        await advance(ALERTING_HEARTBEAT_TIMEOUT_MS - 1);
        expect(notify).not.toHaveBeenCalled();

        await advance(1);
        expect(notify).toHaveBeenCalledTimes(1);
        const message = getMessage(0);

        expect(message).toContain('no heartbeat since cluster\\-helper started at 18\\-11\\-2026 18:00 UTC');
    });

    it('reports a lost heartbeat once, then the recovery once', async () => {
        await advance(MINUTE);
        await monitor.recordHeartbeat();

        await advance(ALERTING_HEARTBEAT_TIMEOUT_MS + MINUTE);
        expect(notify).toHaveBeenCalledTimes(1);
        const message = getMessage(0);

        expect(message).toContain('**Alerting is down**');
        const message4 = getMessage(0);

        expect(message4).toContain('the last heartbeat was at 18\\-11\\-2026 18:01 UTC');

        await monitor.recordHeartbeat();
        await monitor.recordHeartbeat();
        expect(notify).toHaveBeenCalledTimes(2);
        const message2 = getMessage(1);

        expect(message2).toContain('**Alerting recovered**');
        const message3 = getMessage(1);

        expect(message3).toContain('after 6 min without them');
    });

    it('retries the report on the next check when Telegram fails', async () => {
        notify.mockRejectedValueOnce(new Error('Telegram is down'));

        await advance(ALERTING_HEARTBEAT_TIMEOUT_MS);
        expect(notify).toHaveBeenCalledTimes(1);

        await advance(ALERTING_HEARTBEAT_CHECK_INTERVAL_MS);
        expect(notify).toHaveBeenCalledTimes(2);

        await advance(5 * ALERTING_HEARTBEAT_CHECK_INTERVAL_MS);
        expect(notify).toHaveBeenCalledTimes(2);
    });

    it('does not send twice when checks come while a report is being sent', async () => {
        let finishSend = () => {};

        notify.mockImplementationOnce(() => new Promise<void>((resolve) => {
            finishSend = resolve;
        }));

        await advance(ALERTING_HEARTBEAT_TIMEOUT_MS + 3 * ALERTING_HEARTBEAT_CHECK_INTERVAL_MS);
        finishSend();
        await advance(3 * ALERTING_HEARTBEAT_CHECK_INTERVAL_MS);

        expect(notify).toHaveBeenCalledTimes(1);
    });

    it('reports the recovery when a heartbeat arrives while the outage report is being sent', async () => {
        let finishSend = () => {};

        notify.mockImplementationOnce(() => new Promise<void>((resolve) => {
            finishSend = resolve;
        }));

        await advance(ALERTING_HEARTBEAT_TIMEOUT_MS);
        await monitor.recordHeartbeat();
        finishSend();
        await advance(0);

        expect(notify).toHaveBeenCalledTimes(2);
        const message = getMessage(1);

        expect(message).toContain('**Alerting recovered**');
    });

    it('retries a failed recovery report until it is sent, then only once', async () => {
        await advance(ALERTING_HEARTBEAT_TIMEOUT_MS);
        notify.mockRejectedValueOnce(new Error('Telegram is down'));
        await monitor.recordHeartbeat();
        expect(notify).toHaveBeenCalledTimes(2);

        await advance(2 * ALERTING_HEARTBEAT_CHECK_INTERVAL_MS);
        await monitor.recordHeartbeat();

        expect(notify).toHaveBeenCalledTimes(3);
        const message = getMessage(2);

        expect(message).toContain('**Alerting recovered**');
    });

    describe('outage report', () => {
        it('sets the outage once it is reported and clears it on the recovery', async () => {
            await advance(ALERTING_HEARTBEAT_TIMEOUT_MS);
            expect(setOutage).toHaveBeenCalledTimes(1);
            expect(setOutage).toHaveBeenLastCalledWith({ silentSince: START });

            await monitor.recordHeartbeat();
            expect(setOutage).toHaveBeenCalledTimes(2);
            expect(setOutage).toHaveBeenLastCalledWith(null);
        });

        it('sets nothing while heartbeats arrive', async () => {
            for (let minute = 0; minute < 10; minute++) {
                await advance(MINUTE);
                await monitor.recordHeartbeat();
            }

            expect(setOutage).not.toHaveBeenCalled();
        });

        it('reports the recovery after a restart as soon as the first heartbeat arrives', async () => {
            monitor.stop();
            monitor = startMonitor({ silentSince: START - 20 * MINUTE });

            await advance(ALERTING_HEARTBEAT_CHECK_INTERVAL_MS);
            await monitor.recordHeartbeat();

            expect(notify).toHaveBeenCalledTimes(1);
            const message = getMessage(0);

            expect(message).toContain('**Alerting recovered**');
            expect(message).toContain('after 21 min without them');
            expect(setOutage).toHaveBeenLastCalledWith(null);
        });

        it('does not report a recovery after a restart while no heartbeat has arrived', async () => {
            monitor.stop();
            monitor = startMonitor({ silentSince: START - 20 * MINUTE });

            await advance(ALERTING_HEARTBEAT_TIMEOUT_MS - 1);

            expect(notify).not.toHaveBeenCalled();
        });

        it('does not repeat the outage report after a restart while the outage goes on', async () => {
            monitor.stop();
            monitor = startMonitor({ silentSince: START - 20 * MINUTE });

            await advance(2 * ALERTING_HEARTBEAT_TIMEOUT_MS);

            expect(notify).not.toHaveBeenCalled();
            expect(setOutage).not.toHaveBeenCalled();
        });

        it('asks the report to retry a failed save on every check', async () => {
            await advance(3 * ALERTING_HEARTBEAT_CHECK_INTERVAL_MS);

            expect(retrySave).toHaveBeenCalledTimes(3);
        });
    });

    it('starts one interval and stops it', async () => {
        monitor.start();
        const timerCount = vi.getTimerCount();

        expect(timerCount).toBe(1);

        monitor.stop();
        const timerCount2 = vi.getTimerCount();

        expect(timerCount2).toBe(0);

        await advance(2 * ALERTING_HEARTBEAT_TIMEOUT_MS);
        expect(notify).not.toHaveBeenCalled();
    });
});

describe('formatDurationMinutes', () => {
    it('formats minutes and hours', () => {
        const formattedDurationMinutes = formatDurationMinutes(10_000);

        expect(formattedDurationMinutes).toBe('1 min');
        const formattedDurationMinutes3 = formatDurationMinutes(5 * MINUTE);

        expect(formattedDurationMinutes3).toBe('5 min');
        const formattedDurationMinutes2 = formatDurationMinutes(60 * MINUTE);

        expect(formattedDurationMinutes2).toBe('1 h');
        const formattedDurationMinutes4 = formatDurationMinutes(83 * MINUTE);

        expect(formattedDurationMinutes4).toBe('1 h 23 min');
    });
});
