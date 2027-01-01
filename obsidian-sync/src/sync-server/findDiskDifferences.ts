import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import type { ServerDiskEntry, ServerIndexRow } from '../vault-store/ServerIndex';

/** `missing` and `new` are about the disk. */
export type DiskDifferenceKind = 'missing' | 'new' | 'changed';

export type DiskDifference = {
    path: RelativePath;
    kind: DiskDifferenceKind;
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

function getKind(expected: ServerDiskEntry | null, actual: ServerDiskEntry | null): DiskDifferenceKind {
    if (actual === null) {
        return 'missing';
    }

    if (expected === null) {
        return 'new';
    }

    return 'changed';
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
            const expected = expectedEntries.get(path) ?? null;
            const actual = diskEntries.get(path) ?? null;

            return {
                path,
                kind: getKind(expected, actual),
                expected,
                actual,
            };
        })
        .filter(({ expected, actual }) => !areSame(expected, actual));
}
