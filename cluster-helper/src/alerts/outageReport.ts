import { randomBytes } from 'node:crypto';
import {
    mkdirSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';

import { isFiniteNumber } from 'senaev-utils/src/types/Number/FiniteNumber';
import { isNotFoundError } from 'senaev-utils/src/utils/Error/isNotFoundError/isNotFoundError';

import { logger } from '../logger';

/** An outage that began at `silentSince` and that the Telegram chat was told about. */
export type ReportedOutage = { silentSince: number };

export type OutageReport = {
    /** The outage the chat was told about, or `null` when there is none. */
    getOutage: () => ReportedOutage | null;
    /**
     * Sets what the chat was told and saves it to the file before it returns. The save is
     * expected to succeed: a failure is logged, not thrown and not retried, and the new value stays
     * in memory. The file is small and written rarely, so the calls are synchronous.
     */
    setOutage: (outage: ReportedOutage | null) => void;
};

/**
 * The file exists only while an outage is reported, so a missing file means there was none. An unreadable file is treated the same way and logged:
 * the caller must start either way, and the worst case is one missed recovery message.
 */
function readOutage(filePath: string): ReportedOutage | null {
    let content: string;

    try {
        content = readFileSync(filePath, 'utf8');
    } catch (error) {
        if (!isNotFoundError(error)) {
            logger.error(error, '❌ Failed to read the outage report, starting without it');
        }

        return null;
    }

    try {
        const parsed = JSON.parse(content) as Partial<ReportedOutage> | null;

        if (isFiniteNumber(parsed?.silentSince)) {
            return { silentSince: parsed.silentSince };
        }

        return null;
    } catch (error) {
        logger.error(error, '❌ The outage report file is not valid JSON, starting without it');

        return null;
    }
}

function writeOutage(filePath: string, outage: ReportedOutage | null): void {
    if (outage === null) {
        rmSync(filePath, { force: true });

        return;
    }

    const directory = dirname(filePath);
    const content = `${JSON.stringify(outage)}\n`;
    // Next to the file, so the rename stays on one filesystem and swaps the content atomically.
    const temporaryPath = `${filePath}.${randomBytes(6).toString('hex')}.tmp`;

    mkdirSync(directory, { recursive: true });

    try {
        writeFileSync(temporaryPath, content, { flag: 'wx' });
        renameSync(temporaryPath, filePath);
    } catch (error) {
        rmSync(temporaryPath, { force: true });

        throw error;
    }
}

/**
 * Keeps what the chat was told about an outage in a file, so that it survives a restart: after the
 * restart the caller still knows that the outage was reported and can report the recovery.
 * The file should be on a volume that outlives the process.
 */
export function createOutageReport(filePath: string): OutageReport {
    let outage = readOutage(filePath);

    function setOutage(newOutage: ReportedOutage | null): void {
        outage = newOutage;

        try {
            writeOutage(filePath, newOutage);
        } catch (error) {
            logger.error(error, '❌ Failed to save the outage report');
        }
    }

    return {
        getOutage: () => outage,
        setOutage,
    };
}
