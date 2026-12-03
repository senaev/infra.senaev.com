import { randomBytes } from 'node:crypto';
import {
    mkdirSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';

import { isFiniteNumber } from 'senaev-utils/src/types/Number/FiniteNumber';
import { isNotFoundError } from 'senaev-utils/src/utils/Error/isNotFoundError/isNotFoundError';
import { Signal } from 'senaev-utils/src/utils/Signal/Signal';

import { logger } from '../logger';

/** An outage that began at `silentSince` and that the Telegram chat was told about. */
export type ReportedOutage = { silentSince: number };

/**
 * Keeps what the chat was told about an outage in a file, so that it survives a restart: after the
 * restart the caller still knows that the outage was reported and can report the recovery.
 * The file should be on a volume that outlives the process.
 *
 * The file exists only while an outage is reported, so a missing file means there was none. An
 * unreadable file is treated the same way and logged: the caller must start either way, and the
 * worst case is one missed recovery message.
 *
 * The value of the signal is the outage the chat was told about, or `null` when there is none.
 * Each change is saved to the file before `dispatch` returns. The save is expected to succeed: a
 * failure is logged, not thrown and not retried, and the new value stays in the signal. The file is
 * small and written rarely, so the writes are synchronous.
 */
export function createOutageReport(filePath: string): Signal<ReportedOutage | null> {
    let outage: ReportedOutage | null = null;

    try {
        const content = readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(content) as Partial<ReportedOutage> | null;

        if (isFiniteNumber(parsed?.silentSince)) {
            outage = { silentSince: parsed.silentSince };
        }
    } catch (error) {
        if (!isNotFoundError(error)) {
            logger.error(error, '❌ Failed to read the outage report, starting without it');
        }
    }

    const outageReport = new Signal<ReportedOutage | null>(
        outage,
        (currentOutage, nextOutage) => currentOutage?.silentSince === nextOutage?.silentSince
    );

    outageReport.subscribe((newOutage) => {
        try {
            if (newOutage === null) {
                rmSync(filePath, { force: true });

                return;
            }

            const directory = dirname(filePath);
            const content = `${JSON.stringify(newOutage)}\n`;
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
        } catch (error) {
            logger.error(error, '❌ Failed to save the outage report');
        }
    });

    return outageReport;
}
