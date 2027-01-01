import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import { logger } from '../logger';

import type { DiskDifference } from './findDiskDifferences';
import type { ServerDiskEntry, ServerIndex } from './ServerIndex';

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

function getMessage({ expected, actual }: DiskDifference): string {
    if (actual === null) {
        return '⚠️ Lost from the disk, the devices must send it again';
    }

    if (expected === null) {
        return '🆕 New on the disk';
    }

    return '✏️ Changed on the disk';
}

/** Nothing for a missing file. */
function getChanges({
    path, expected, actual,
}: DiskDifference): { path: RelativePath; entry: ServerDiskEntry }[] {
    if (actual === null) {
        return [];
    }

    if (expected?.type !== 'file' || actual.type !== 'file') {
        return [
            {
                path,
                entry: actual,
            },
        ];
    }

    return [
        {
            path,
            entry: {
                ...actual,
                // Programs replace a file with a new one, and then the disk has the time of the replacement.
                createdAt: Math.min(expected.createdAt, actual.createdAt),
            },
        },
    ];
}

/**
 * Makes the index the same as the disk, and logs each difference. The index forgets a file that is missing on the disk:
 * a deletion is saved to the index first, so the file was lost.
 */
export function acceptDiskDifferences({ index, differences }: {
    index: ServerIndex;
    differences: readonly DiskDifference[];
}): void {
    const lostPaths = differences.filter(({ actual }) => actual === null).map(({ path }) => path);
    const changes = differences.flatMap(getChanges);

    index.saveChanges(changes);

    if (lostPaths.length > 0) {
        index.forgetLostPaths(lostPaths);
    }

    for (const difference of differences) {
        const message = getMessage(difference);

        logger.warn({
            path: difference.path,
            expected: describeEntry(difference.expected),
            actual: describeEntry(difference.actual),
        }, message);
    }

    if (lostPaths.length > 0) {
        const { stateId } = index.getLastChange();

        logger.warn({
            stateId,
            lostPathsCount: lostPaths.length,
        }, '⚠️ New state ID after a loss, the devices compare all files');
    }
}
