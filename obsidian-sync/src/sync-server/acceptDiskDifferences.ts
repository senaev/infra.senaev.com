import { logger } from '../logger';

import type { DiskDifference } from './findDiskDifferences';
import type { ServerDiskEntry, ServerIndex } from './ServerIndex';

/** `deleted` only while `ob` runs: it deletes files itself. Otherwise the devices must send a missing file again. */
export type MissingFileMeaning = 'lost' | 'deleted';

function describeEntry(entry: ServerDiskEntry | null) {
    if (entry?.type !== 'file') {
        return entry;
    }

    const {
        type, hash, size, modifiedAt,
    } = entry;

    return {
        type,
        hash,
        size,
        modifiedAt: new Date(modifiedAt).toISOString(),
    };
}

function getMessage({ expected, actual }: DiskDifference, missingFileMeaning: MissingFileMeaning): string {
    if (actual === null) {
        return missingFileMeaning === 'lost'
            ? '⚠️ Lost from the disk, the devices must send it again'
            : '🗑️ Deleted on the disk';
    }

    return expected === null ? '🆕 New on the disk' : '✏️ Changed on the disk';
}

/** Makes the index the same as the disk, and logs each difference. */
export function acceptDiskDifferences({
    index, differences, missingFileMeaning,
}: {
    index: ServerIndex;
    differences: readonly DiskDifference[];
    missingFileMeaning: MissingFileMeaning;
}): void {
    const isLost = ({ actual }: DiskDifference) => actual === null && missingFileMeaning === 'lost';
    const lostPaths = differences.filter(isLost).map(({ path }) => path);
    const changes = differences
        .filter((difference) => !isLost(difference))
        .map(({
            path, expected, actual,
        }) => {
            if (expected?.type === 'file' && actual?.type === 'file') {
                return {
                    path,
                    entry: {
                        ...actual,
                        // Programs replace a file with a new one, and then the disk has the time of the replacement.
                        createdAt: Math.min(expected.createdAt, actual.createdAt),
                    },
                };
            }

            return {
                path,
                entry: actual ?? { type: 'deleted' as const },
            };
        });

    index.saveChanges(changes);

    if (lostPaths.length > 0) {
        index.forgetLostPaths(lostPaths);
    }

    for (const difference of differences) {
        const message = getMessage(difference, missingFileMeaning);
        const fields = {
            path: difference.path,
            expected: describeEntry(difference.expected),
            actual: describeEntry(difference.actual),
        };

        if (isLost(difference)) {
            logger.warn(fields, message);
        } else {
            logger.info(fields, message);
        }
    }

    if (lostPaths.length > 0) {
        const { stateId } = index.getLastChange();

        logger.warn({
            stateId,
            lostPathsCount: lostPaths.length,
        }, '⚠️ New state ID after a loss, the devices compare all files');
    }
}
