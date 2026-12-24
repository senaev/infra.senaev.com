import { Counter, Registry } from 'prom-client';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import { MILLISECONDS_IN_SECOND } from 'senaev-utils/src/types/Time/const';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';

/** The feature of the service that uses the vault, as a metric label. */
export type VaultSource =
    | 'mcp'
    | 'telegram'
    | 'reminders'
    | 'diary'
    | 'short_links'
    | 'job_search'
    | 'milestones'
    | 'public_files'
    | 'metrics';

export type VaultWriteOperation = 'create' | 'replace' | 'remove';

export type VaultStoreMetrics = ReturnType<typeof createVaultStoreMetrics>;

/** Counters of the vault store, without file paths in the labels. */
export function createVaultStoreMetrics() {
    const registry = new Registry();
    const registers = [registry];
    const reads = new Counter({
        name: 'obsidian_vault_store_reads_total',
        help: 'Files read from the vault.',
        labelNames: ['source'],
        registers,
    });
    const readBytes = new Counter({
        name: 'obsidian_vault_store_read_bytes_total',
        help: 'Bytes read from the vault.',
        labelNames: ['source'],
        registers,
    });
    const writes = new Counter({
        name: 'obsidian_vault_store_writes_total',
        help: 'Files created, replaced or removed in the vault.',
        labelNames: [
            'source',
            'operation',
        ],
        registers,
    });
    const writtenBytes = new Counter({
        name: 'obsidian_vault_store_written_bytes_total',
        help: 'Bytes written to the vault.',
        labelNames: ['source'],
        registers,
    });
    const unchangedWrites = new Counter({
        name: 'obsidian_vault_store_unchanged_writes_total',
        help: 'Writes skipped because the file already had this content.',
        labelNames: ['source'],
        registers,
    });
    const conflicts = new Counter({
        name: 'obsidian_vault_store_conflicts_total',
        help: 'Writes refused because the file was not the expected version.',
        labelNames: ['source'],
        registers,
    });
    const diskSeconds = new Counter({
        name: 'obsidian_vault_store_disk_seconds_total',
        help: 'Time spent reading and writing files on the disk.',
        labelNames: ['operation'],
        registers,
    });

    return {
        recordRead: ({
            source, bytes, duration,
        }: { source: VaultSource; bytes: Bytes; duration: Milliseconds }): void => {
            reads.inc({ source });
            readBytes.inc({ source }, bytes);
            diskSeconds.inc({ operation: 'read' }, duration / MILLISECONDS_IN_SECOND);
        },
        recordWrite: ({
            source, operation, bytes, duration,
        }: {
            source: VaultSource;
            operation: VaultWriteOperation;
            bytes: Bytes;
            duration: Milliseconds;
        }): void => {
            writes.inc({
                source,
                operation,
            });
            writtenBytes.inc({ source }, bytes);
            diskSeconds.inc({ operation }, duration / MILLISECONDS_IN_SECOND);
        },
        recordUnchangedWrite: (source: VaultSource): void => {
            unchangedWrites.inc({ source });
        },
        recordConflict: (source: VaultSource): void => {
            conflicts.inc({ source });
        },
        /** The counters in the Prometheus text format. */
        render: (): Promise<string> => registry.metrics(),
    };
}
