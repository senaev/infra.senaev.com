import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { MILLISECONDS_IN_MINUTE, MINUTES_IN_HOUR } from 'senaev-utils/src/types/Time/const';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';
import { abortableTimeout } from 'senaev-utils/src/utils/Abort/abortableTimeout/abortableTimeout';
import { millisecondsSince } from 'senaev-utils/src/utils/timers/millisecondsSince/millisecondsSince';

import { logger } from '../logger';
import type { VaultFileManager } from '../vault-store/VaultFileManager';

import { checkDisk } from './checkDisk';
import type { ServerIndex } from './ServerIndex';
import type { SyncMetrics } from './syncMetrics';

/** A check of the vault takes about 13 seconds on the server. */
const CHECK_INTERVAL_MS: Milliseconds = MILLISECONDS_IN_MINUTE * MINUTES_IN_HOUR;
const RETRY_INTERVAL_MS: Milliseconds = 5000;

type DiskChecks = {
    close: () => Promise<void>;
};

/** Checks the disk at once and then every hour. After a failure it tries again soon. */
export function startDiskChecks({
    index, files, metrics,
}: {
    index: ServerIndex;
    files: VaultFileManager;
    metrics: Pick<SyncMetrics, 'recordDiskCheck' | 'recordFailedDiskCheck'>;
}): DiskChecks {
    const controller = new AbortController();
    const { signal } = controller;
    const execution = createCommandExecution({ signal });

    /** Returns the time until the next check. */
    const check = async (): Promise<Milliseconds> => {
        const startedAt = performance.now();

        try {
            const differences = await checkDisk({
                index,
                files,
                execution,
            });

            metrics.recordDiskCheck(differences);
        } catch (error) {
            if (!signal.aborted) {
                metrics.recordFailedDiskCheck();
                // Normal: a file can be removed between the listing and the reading.
                logger.warn(error, '⚠️ The disk check failed and changed nothing, the next one tries again');
            }

            return RETRY_INTERVAL_MS;
        }

        logger.info({
            ...index.getLastChange(),
            durationMs: millisecondsSince(startedAt),
        }, '✅ Disk check done');

        return CHECK_INTERVAL_MS;
    };

    const checkUntilAborted = async () => {
        while (!signal.aborted) {
            const delay = await check();

            await abortableTimeout(delay, signal);
        }
    };

    const checks = checkUntilAborted();

    return {
        close: async () => {
            controller.abort(new Error('Service stopping'));
            await checks;
        },
    };
}
