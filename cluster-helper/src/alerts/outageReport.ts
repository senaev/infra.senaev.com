import { randomBytes } from 'node:crypto';
import {
    mkdirSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';

import { isFiniteNumber } from 'senaev-utils/src/types/Number/FiniteNumber';
import { isNotFoundError } from 'senaev-utils/src/utils/Error/isNotFoundError/isNotFoundError';
import { deepEqual } from 'senaev-utils/src/utils/Object/deepEqual/deepEqual';
import { ValueSignal } from 'senaev-utils/src/utils/ValueSignal/ValueSignal';

import { logger } from '../logger';

export type ReportedOutage = { silentSince: number };

export function createOutageReport(filePath: string): ValueSignal<ReportedOutage | null> {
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

    const outageReport = new ValueSignal<ReportedOutage | null>(outage, deepEqual);

    outageReport.subscribe((newOutage) => {
        try {
            if (newOutage === null) {
                rmSync(filePath, { force: true });

                return;
            }

            const directory = dirname(filePath);
            const content = `${JSON.stringify(newOutage)}\n`;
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
