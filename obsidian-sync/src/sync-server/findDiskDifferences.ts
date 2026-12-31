import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import type { ServerDiskEntry, ServerIndexRow } from './ServerIndex';

export type DiskDifference = {
    path: RelativePath;
    /** What the index has. `null` when it does not know the path, or knows it as deleted. */
    expected: ServerDiskEntry | null;
    /** What the disk has. `null` when nothing is there. */
    actual: ServerDiskEntry | null;
};

function areSame(expected: ServerDiskEntry | null, actual: ServerDiskEntry | null): boolean {
    if (expected?.type === 'file' && actual?.type === 'file') {
        return expected.hash === actual.hash && expected.modifiedAt === actual.modifiedAt;
    }

    return expected?.type === actual?.type;
}

export function findDiskDifferences({ indexRows, diskEntries }: {
    indexRows: readonly ServerIndexRow[];
    diskEntries: ReadonlyMap<RelativePath, ServerDiskEntry>;
}): DiskDifference[] {
    const expectedEntries = new Map<RelativePath, ServerDiskEntry>();

    for (const { path, entry } of indexRows) {
        if (entry.type !== 'deleted') {
            expectedEntries.set(path, entry);
        }
    }

    const paths = new Set([
        ...expectedEntries.keys(),
        ...diskEntries.keys(),
    ]);

    return [...paths]
        .map((path) => {
            return {
                path,
                expected: expectedEntries.get(path) ?? null,
                actual: diskEntries.get(path) ?? null,
            };
        })
        .filter(({ expected, actual }) => !areSame(expected, actual));
}
