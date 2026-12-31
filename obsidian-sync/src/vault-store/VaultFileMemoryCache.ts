import { LRUCache } from 'lru-cache';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import { MILLISECONDS_IN_DAY } from 'senaev-utils/src/types/Time/const';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';
import type { UnsignedInteger } from 'senaev-utils/src/types/Number/UnsignedInteger';

const MAX_AGE: Milliseconds = MILLISECONDS_IN_DAY;
const MAX_TOTAL_BYTES: Bytes = 256 * 1024 * 1024;
const MAX_REMEMBERED_FILE_BYTES: Bytes = 10 * 1024 * 1024;

export type VaultFileMemoryCacheUsage = {
    files: UnsignedInteger;
    bytes: Bytes;
};

/** Why a file left the memory by itself. */
export type VaultFileMemoryCacheRemovalReason = 'age' | 'limit';

/**
 * The contents of the files that were used during the last day, shared by all file managers. Only the
 * service writes to the vault, so they are the same as on the disk.
 */
export class VaultFileMemoryCache {
    private readonly files: LRUCache<RelativePath, Buffer>;

    public constructor({ onRemoval }: { onRemoval: (reason: VaultFileMemoryCacheRemovalReason) => void }) {
        this.files = new LRUCache({
            ttl: MAX_AGE,
            ttlAutopurge: true,
            updateAgeOnGet: true,
            // The library keeps the clock object of its import, which fake timers cannot replace.
            perf: { now: () => performance.now() },
            maxSize: MAX_TOTAL_BYTES,
            maxEntrySize: MAX_REMEMBERED_FILE_BYTES,
            // The library refuses a size of 0, which an empty file has.
            sizeCalculation: (bytes) => Math.max(1, bytes.byteLength),
            dispose: (_bytes, _path, reason) => {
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
        return this.files.get(path);
    }

    /** Does nothing with a file over the limit for one file, except that an older copy is forgotten. */
    public remember(path: RelativePath, bytes: Buffer): void {
        this.files.set(path, bytes);
    }

    public forget(path: RelativePath): void {
        this.files.delete(path);
    }

    public usage(): VaultFileMemoryCacheUsage {
        return {
            files: this.files.size,
            bytes: this.files.calculatedSize,
        };
    }
}
