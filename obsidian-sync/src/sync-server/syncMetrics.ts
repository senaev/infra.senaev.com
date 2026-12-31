import {
    Counter, Gauge, Histogram, Registry,
} from 'prom-client';
import type { SyncConflictReport } from 'senaev-utils/src/obsidianSync/SyncApi';
import { MILLISECONDS_IN_SECOND } from 'senaev-utils/src/types/Time/const';
import type { UnixTimeMs } from 'senaev-utils/src/types/Time/UnixTimeMs';

import type { DiskCheckType } from './checkDisk';
import type { DiskDifference } from './findDiskDifferences';

export type SyncRequestAction = 'upload' | 'create_folder' | 'delete' | 'download';

/** `outdated` is normal: the device has not seen the last version, so it asks for the changes and tries again. */
export type SyncRequestResult = 'done' | 'outdated' | 'failed';

export type SyncMetrics = ReturnType<typeof createSyncMetrics>;

/** See "When something is kept twice" in `senaev-utils/src/obsidianSync/README.md`. */
function isSomethingKeptTwice(result: SyncConflictReport['result']): boolean {
    return result.type === 'conflicted_copy' || (result.type === 'merged_texts' && result.linesKeptTwice > 0);
}

function getDifferenceKind({ expected, actual }: DiskDifference): 'missing' | 'new' | 'changed' {
    if (actual === null) {
        return 'missing';
    }

    return expected === null ? 'new' : 'changed';
}

/** Metrics of the sync, without file paths in the labels. */
export function createSyncMetrics() {
    const registry = new Registry();
    const registers = [registry];
    const requests = new Counter({
        name: 'obsidian_sync_requests_total',
        help: 'Files and folders that the devices sent, deleted or downloaded.',
        labelNames: [
            'device',
            'action',
            'result',
        ],
        registers,
    });
    const lastContact = new Gauge({
        name: 'obsidian_sync_last_contact_timestamp_seconds',
        help: 'When the device asked for changes the last time.',
        labelNames: ['device'],
        registers,
    });
    const deliverySeconds = new Histogram({
        name: 'obsidian_sync_delivery_seconds',
        help: 'Time from the last edit of a file to its download by a device, also when the device was offline.',
        labelNames: ['device'],
        buckets: [
            1,
            2,
            5,
            10,
            30,
            60,
            300,
            3600,
        ],
        registers,
    });
    const conflicts = new Counter({
        name: 'obsidian_sync_conflicts_total',
        help: 'Conflicts that the devices resolved.',
        labelNames: [
            'device',
            'type',
            'kept_twice',
        ],
        registers,
    });
    const diskChecks = new Counter({
        name: 'obsidian_sync_disk_checks_total',
        help: 'Comparisons of the disk with the index.',
        labelNames: [
            'type',
            'result',
        ],
        registers,
    });
    const diskDifferences = new Counter({
        name: 'obsidian_sync_disk_differences_total',
        help: 'Differences between the disk and the index.',
        labelNames: [
            'check',
            'kind',
        ],
        registers,
    });
    const wrongTokens = new Counter({
        name: 'obsidian_sync_wrong_tokens_total',
        help: 'Requests without the right token.',
        registers,
    });

    return {
        recordWrongToken: (): void => {
            wrongTokens.inc();
        },
        recordContact: (device: string): void => {
            lastContact.setToCurrentTime({ device });
        },
        recordRequest: (labels: { device: string; action: SyncRequestAction; result: SyncRequestResult }): void => {
            requests.inc(labels);
        },
        recordDelivery: (device: string, modifiedAt: UnixTimeMs): void => {
            deliverySeconds.observe({ device }, (Date.now() - modifiedAt) / MILLISECONDS_IN_SECOND);
        },
        recordConflict: (device: string, result: SyncConflictReport['result']): void => {
            const keptTwice = isSomethingKeptTwice(result);

            conflicts.inc({
                device,
                type: result.type,
                kept_twice: String(keptTwice),
            });
        },
        recordDiskCheck: (type: DiskCheckType, differences: readonly DiskDifference[]): void => {
            diskChecks.inc({
                type,
                result: 'done',
            });

            for (const difference of differences) {
                diskDifferences.inc({
                    check: type,
                    kind: getDifferenceKind(difference),
                });
            }
        },
        recordFailedDiskCheck: (type: DiskCheckType): void => {
            diskChecks.inc({
                type,
                result: 'failed',
            });
        },
        /** The metrics in the Prometheus text format. */
        render: (): Promise<string> => registry.metrics(),
    };
}
