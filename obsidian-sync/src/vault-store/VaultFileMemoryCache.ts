import type { Stats } from 'node:fs';

import { LRUCache } from 'lru-cache';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import { MILLISECONDS_IN_SECOND } from 'senaev-utils/src/types/Time/const';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';
import type { UnsignedInteger } from 'senaev-utils/src/types/Number/UnsignedInteger';

/** Short while `ob` also changes the files: a copy in memory can be older than the file by this time. */
const MAX_AGE: Milliseconds = MILLISECONDS_IN_SECOND;
const MAX_TOTAL_BYTES: Bytes = 256 * 1024 * 1024;
const MAX_REMEMBERED_FILE_BYTES: Bytes = 10 * 1024 * 1024;

/** The fields that show whether a file has changed. */
export type FileVersion = Pick<Stats, 'size' | 'mtimeMs' | 'ctimeMs'>;

type RememberedFile = {
    bytes: Buffer;
    /** `null` after a write of our own, which does not ask the disk for the new version. */
    version: FileVersion | null;
};

export type VaultFileMemoryCacheUsage = {
    files: UnsignedInteger;
    bytes: Bytes;
};

/** Why a file left the memory by itself. */
export type VaultFileMemoryCacheRemovalReason = 'age' | 'limit';

export function isSameFileVersion(a: FileVersion, b: FileVersion): boolean {
    return a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
}

/**
 * The contents of the files that were read or written a moment ago, shared by all file managers.
 * The age counts from the read or the write, not from the last use: otherwise a file that is read
 * all the time would never be read from the disk again.
 */
export class VaultFileMemoryCache {
    private readonly files: LRUCache<RelativePath, RememberedFile>;

    public constructor({ onRemoval }: { onRemoval: (reason: VaultFileMemoryCacheRemovalReason) => void }) {
        this.files = new LRUCache({
            ttl: MAX_AGE,
            ttlAutopurge: true,
            // The library keeps the clock object of its import, which fake timers cannot replace.
            perf: { now: () => performance.now() },
            maxSize: MAX_TOTAL_BYTES,
            maxEntrySize: MAX_REMEMBERED_FILE_BYTES,
            // The library refuses a size of 0, which an empty file has.
            sizeCalculation: ({ bytes }) => Math.max(1, bytes.byteLength),
            dispose: (_file, _path, reason) => {
                if (reason === 'expire') {
                    onRemoval('age');
                }

                if (reason === 'evict') {
                    onRemoval('limit');
                }
            },
        });
    }

    public get(path: RelativePath): Buffer | undefined {
        return this.files.get(path)?.bytes;
    }

    /** Does nothing with a file over the limit for one file, except that an older copy is forgotten. */
    public remember(path: RelativePath, file: RememberedFile): void {
        this.files.set(path, file);
    }

    public forget(path: RelativePath): void {
        this.files.delete(path);
    }

    /**
     * Forgets the copy unless it is known to be `version`. So whoever asks for the time of a file and
     * then reads it never gets contents older than that time.
     */
    public forgetOtherVersions(path: RelativePath, version: FileVersion): void {
        const remembered = this.files.peek(path);

        if (remembered === undefined) {
            return;
        }

        if (remembered.version === null || !isSameFileVersion(remembered.version, version)) {
            this.files.delete(path);
        }
    }

    public usage(): VaultFileMemoryCacheUsage {
        return {
            files: this.files.size,
            bytes: this.files.calculatedSize,
        };
    }
}
