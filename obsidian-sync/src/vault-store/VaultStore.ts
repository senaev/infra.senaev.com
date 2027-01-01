import type { AbsolutePath } from 'senaev-utils/src/types/Path/AbsolutePath';

import { logger } from '../logger';
import type { ServerIndex } from '../sync-server/ServerIndex';

import { VaultFileManager, type VaultChange } from './VaultFileManager';
import { VaultFileMemoryCache } from './VaultFileMemoryCache';
import { VaultFileTree } from './VaultFileTree';
import { createVaultStoreMetrics, type VaultSource } from './vaultStoreMetrics';

/**
 * The only way to the files of the vault: each feature of the service reads and writes them with its
 * own file manager. It does not decide which files a feature may see: that stays with the feature.
 * Each write also updates the index of the sync, so a feature does not need to know about it.
 */
export class VaultStore {
    private readonly root: AbsolutePath;
    private readonly index: ServerIndex;
    private readonly metrics = createVaultStoreMetrics();
    private readonly fileCache = new VaultFileMemoryCache({ onRemoval: this.metrics.recordMemoryRemoval });
    private readonly fileTree: VaultFileTree;
    private readonly listeners = new Set<(change: VaultChange) => void>();
    private readonly diskDifferenceListeners = new Set<VoidFunction>();

    public constructor({ root, index }: { root: AbsolutePath; index: ServerIndex }) {
        this.root = root;
        this.index = index;
        this.fileTree = new VaultFileTree(index);
    }

    public createFileManagerForSource(source: VaultSource): VaultFileManager {
        return new VaultFileManager({
            root: this.root,
            source,
            index: this.index,
            fileCache: this.fileCache,
            fileTree: this.fileTree,
            metrics: this.metrics,
            notifyChange: (change) => {
                this.notifyListeners(change);
            },
            notifyDiskDifference: () => {
                this.diskDifferenceListeners.forEach((listener) => listener());
            },
        });
    }

    /**
     * Calls `listener` each time when a file that a manager needs from the disk has other contents than in the index,
     * or is missing. Returns the function that stops it.
     */
    public onDiskDifference(listener: VoidFunction): VoidFunction {
        this.diskDifferenceListeners.add(listener);

        return () => {
            this.diskDifferenceListeners.delete(listener);
        };
    }

    /** Calls `listener` after each write of any file manager, and returns the function that stops it. */
    public onChange(listener: (change: VaultChange) => void): () => void {
        this.listeners.add(listener);

        return () => {
            this.listeners.delete(listener);
        };
    }

    /** The metrics of all file managers in the Prometheus text format. */
    public renderMetrics(): Promise<string> {
        const memoryUsage = this.fileCache.usage();

        return this.metrics.render(memoryUsage);
    }

    private notifyListeners(change: VaultChange): void {
        for (const listener of this.listeners) {
            try {
                listener(change);
            } catch (error) {
                // The file is already written, so a broken listener must not fail the write.
                logger.error({ err: error }, '❌ A listener of vault changes failed');
            }
        }
    }
}
