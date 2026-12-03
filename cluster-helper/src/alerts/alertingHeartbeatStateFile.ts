import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { isNumber } from 'senaev-utils/src/types/Number/Number';
import { isNotFoundError } from 'senaev-utils/src/utils/Error/isNotFoundError/isNotFoundError';
import { replaceFileAtomically } from 'senaev-utils/src/utils/fs/atomicFileWrite/atomicFileWrite';

import { logger } from '../logger';

import type { ReportedOutage } from './alertingHeartbeatMonitor';

/** In a volume of the node, so the state survives a restart of the pod (see the Deployment). */
export const ALERTING_HEARTBEAT_STATE_FILE = '/state/alerting-heartbeat.json';

type AlertingHeartbeatState = { reportedOutageSince: number | null };

/**
 * The outage that the chat was told about before the last stop. A missing file means there was
 * none. An unreadable file is treated the same way and logged: the monitor must start either way,
 * and the worst case is one missed recovery message.
 */
export async function readReportedOutage(filePath: string): Promise<ReportedOutage | null> {
    let content: string;

    try {
        content = await readFile(filePath, 'utf8');
    } catch (error) {
        if (!isNotFoundError(error)) {
            logger.error(error, '❌ Failed to read the alerting heartbeat state, starting without it');
        }

        return null;
    }

    try {
        const state = JSON.parse(content) as Partial<AlertingHeartbeatState>;

        if (isNumber(state.reportedOutageSince) && Number.isFinite(state.reportedOutageSince)) {
            return { silentSince: state.reportedOutageSince };
        }

        return null;
    } catch (error) {
        logger.error(error, '❌ The alerting heartbeat state file is not valid JSON, starting without it');

        return null;
    }
}

export async function writeReportedOutage(filePath: string, reportedOutage: ReportedOutage | null): Promise<void> {
    const state: AlertingHeartbeatState = { reportedOutageSince: reportedOutage?.silentSince ?? null };

    const directory = dirname(filePath);
    const content = `${JSON.stringify(state)}\n`;

    await mkdir(directory, { recursive: true });
    await replaceFileAtomically(filePath, content);
}
