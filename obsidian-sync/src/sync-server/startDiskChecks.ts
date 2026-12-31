import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';
import { millisecondsSince } from 'senaev-utils/src/utils/timers/millisecondsSince/millisecondsSince';

import { logger } from '../logger';
import type { VaultFileManager } from '../vault-store/VaultFileManager';

import { checkDisk } from './checkDisk';
import type { ServerIndex } from './ServerIndex';
import type { SyncMetrics } from './syncMetrics';

/** The longest delay before the devices learn about a change that another program makes on the disk. */
const QUICK_CHECK_INTERVAL_MS: Milliseconds = 5000;

type DiskChecks = {
    close: () => Promise<void>;
};

/** Runs full checks until one succeeds, and quick ones after it. */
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
    let isFullCheckDone = false;
    let runningCheck: Promise<void> | null = null;

    const check = async () => {
        const type = isFullCheckDone ? 'quick' : 'full';
        const startedAt = performance.now();

        try {
            const differences = await checkDisk({
                type,
                index,
                files,
                execution,
            });

            metrics.recordDiskCheck(type, differences);
        } catch (error) {
            if (!signal.aborted) {
                metrics.recordFailedDiskCheck(type);
                // Normal: a file can be removed between the listing and the reading.
                logger.warn({
                    err: error,
                    type,
                }, '⚠️ The disk check failed and changed nothing, the next one tries again');
            }

            return;
        }

        if (type === 'full') {
            isFullCheckDone = true;
            logger.info({
                ...index.getLastChange(),
                durationMs: millisecondsSince(startedAt),
            }, '✅ Full disk check done');
        }
    };

    const checkIfIdle = () => {
        runningCheck ??= check().finally(() => {
            runningCheck = null;
        });
    };

    checkIfIdle();
    const timer = setInterval(checkIfIdle, QUICK_CHECK_INTERVAL_MS);

    return {
        close: async () => {
            clearInterval(timer);
            controller.abort(new Error('Service stopping'));
            await runningCheck;
        },
    };
}
