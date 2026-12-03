import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { isFiniteNumber } from 'senaev-utils/src/types/Number/FiniteNumber';
import { isNotFoundError } from 'senaev-utils/src/utils/Error/isNotFoundError/isNotFoundError';
import { replaceFileAtomically } from 'senaev-utils/src/utils/fs/atomicFileWrite/atomicFileWrite';

import { logger } from '../logger';

/** An outage that began at `silentSince` and that the Telegram chat was told about. */
export type ReportedOutage = { silentSince: number };

export type OutageReport = {
    /** The outage the chat was told about, or `null` when there is none. */
    getOutage: () => ReportedOutage | null;
    /**
     * Sets what the chat was told and saves it to the file. The save is expected to succeed: a
     * failure is logged, not thrown and not retried, and the new value stays in memory.
     */
    setOutage: (outage: ReportedOutage | null) => Promise<void>;
};

type OutageReportFileContent = { reportedOutageSince: number | null };

/**
 * A missing file means there was no outage. An unreadable file is treated the same way and logged:
 * the caller must start either way, and the worst case is one missed recovery message.
 */
async function readOutage(filePath: string): Promise<ReportedOutage | null> {
    let content: string;

    try {
        content = await readFile(filePath, 'utf8');
    } catch (error) {
        if (!isNotFoundError(error)) {
            logger.error(error, '❌ Failed to read the outage report, starting without it');
        }

        return null;
    }

    try {
        const parsed = JSON.parse(content) as Partial<OutageReportFileContent>;

        if (isFiniteNumber(parsed.reportedOutageSince)) {
            return { silentSince: parsed.reportedOutageSince };
        }

        return null;
    } catch (error) {
        logger.error(error, '❌ The outage report file is not valid JSON, starting without it');

        return null;
    }
}

async function writeOutage(filePath: string, outage: ReportedOutage | null): Promise<void> {
    const fileContent: OutageReportFileContent = { reportedOutageSince: outage?.silentSince ?? null };
    const directory = dirname(filePath);
    const content = `${JSON.stringify(fileContent)}\n`;

    await mkdir(directory, { recursive: true });
    await replaceFileAtomically(filePath, content);
}

/**
 * Keeps what the chat was told about an outage in a file, so that it survives a restart: after the
 * restart the caller still knows that the outage was reported and can report the recovery.
 * The file should be on a volume that outlives the process.
 */
export async function createOutageReport(filePath: string): Promise<OutageReport> {
    let outage = await readOutage(filePath);

    async function setOutage(newOutage: ReportedOutage | null): Promise<void> {
        outage = newOutage;

        try {
            await writeOutage(filePath, newOutage);
        } catch (error) {
            logger.error(error, '❌ Failed to save the outage report');
        }
    }

    return {
        getOutage: () => outage,
        setOutage,
    };
}
