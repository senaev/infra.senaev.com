import type { AbsolutePath } from 'senaev-utils/src/types/Path/AbsolutePath';

import { logger } from '../logger';

import type { ServerIndex } from './ServerIndex';
import { VaultStoreForDiskCheck } from './VaultStoreForDiskCheck';
import { VaultFileManager, type VaultChange } from './VaultFileManager';
import { VaultMemory } from './VaultMemory';
import { createVaultStoreMetrics, type VaultSource } from './vaultStoreMetrics';

/**
 * The only way to the files of the vault: each feature of the service reads and writes them with its
 * own file manager. It does not decide which files a feature may see: that stays with the feature.
 * Each write also updates the index of the sync, so a feature does not need to know about it.
 */
export class VaultStore {
    public readonly forDiskCheck: VaultStoreForDiskCheck;
    private readonly root: AbsolutePath;
    private readonly index: ServerIndex;
    private readonly metrics = createVaultStoreMetrics();
    private readonly memory: VaultMemory;
    private readonly listeners = new Set<(change: VaultChange) => void>();
    private readonly diskDifferenceListeners = new Set<VoidFunction>();

    public constructor({ root, index }: { root: AbsolutePath; index: ServerIndex }) {
        this.root = root;
        this.index = index;
        this.memory = new VaultMemory({
            index,
            onContentRemoval: this.metrics.recordMemoryRemoval,
        });
        this.forDiskCheck = new VaultStoreForDiskCheck({
            root,
            memory: this.memory,
            notifyChange: (change) => {
                this.notifyListeners(change);
            },
        });
    }

    public createFileManagerForSource(source: VaultSource): VaultFileManager {
        return new VaultFileManager({
            root: this.root,
            source,
            index: this.index,
            memory: this.memory,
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

    /**
     * Calls `listener` after each write of any file manager, and after the disk check finds a file that another program
     * changed. Returns the function that stops it.
     */
    public onChange(listener: (change: VaultChange) => void): () => void {
        this.listeners.add(listener);

        return () => {
            this.listeners.delete(listener);
        };
    }

    /** The metrics of all file managers in the Prometheus text format. */
    public renderMetrics(): Promise<string> {
        const memoryUsage = this.memory.usage();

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
