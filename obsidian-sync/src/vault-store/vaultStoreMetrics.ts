import {
    Counter, Gauge, Registry,
} from 'prom-client';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import { MILLISECONDS_IN_SECOND } from 'senaev-utils/src/types/Time/const';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';

import type { VaultFileMemoryCacheRemovalReason } from './VaultFileMemoryCache';
import type { VaultMemoryUsage } from './VaultMemory';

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
    | 'metrics'
    | 'sync';

export type VaultWriteOperation = 'create' | 'replace' | 'remove';

export type VaultStoreMetrics = ReturnType<typeof createVaultStoreMetrics>;

/** Metrics of the vault store, without file paths in the labels. */
export function createVaultStoreMetrics() {
    const registry = new Registry();
    const registers = [registry];
    const reads = new Counter({
        name: 'obsidian_vault_store_reads_total',
        help: 'Files read by the features of the service, from the memory or from the disk.',
        labelNames: [
            'source',
            'from',
        ],
        registers,
    });
    const readBytes = new Counter({
        name: 'obsidian_vault_store_read_bytes_total',
        help: 'Bytes read by the features of the service, from the memory or from the disk.',
        labelNames: [
            'source',
            'from',
        ],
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
    const memoryFiles = new Gauge({
        name: 'obsidian_vault_store_memory_files',
        help: 'Files in the memory of the vault store.',
        registers,
    });
    const memoryBytes = new Gauge({
        name: 'obsidian_vault_store_memory_bytes',
        help: 'Bytes of the files in the memory of the vault store.',
        registers,
    });
    const memoryFrontmatters = new Gauge({
        name: 'obsidian_vault_store_memory_frontmatters',
        help: 'Notes with their parsed frontmatter in the memory of the vault store.',
        registers,
    });
    const memoryNotesWithLinks = new Gauge({
        name: 'obsidian_vault_store_memory_notes_with_links',
        help: 'Notes with their links in the memory of the vault store.',
        registers,
    });
    const memoryRemovals = new Counter({
        name: 'obsidian_vault_store_memory_removals_total',
        help: 'Files that left the memory because of their age or of the memory limit.',
        labelNames: ['reason'],
        registers,
    });

    return {
        recordMemoryRead: (source: VaultSource, bytes: Bytes): void => {
            const labels = {
                source,
                from: 'memory',
            };

            reads.inc(labels);
            readBytes.inc(labels, bytes);
        },
        recordDiskRead: ({
            source, bytes, duration,
        }: { source: VaultSource; bytes: Bytes; duration: Milliseconds }): void => {
            const labels = {
                source,
                from: 'disk',
            };

            reads.inc(labels);
            readBytes.inc(labels, bytes);
            diskSeconds.inc({ operation: 'read' }, duration / MILLISECONDS_IN_SECOND);
        },
        recordMemoryRemoval: (reason: VaultFileMemoryCacheRemovalReason): void => {
            memoryRemovals.inc({ reason });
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
        /** The metrics in the Prometheus text format. */
        render: ({
            files, bytes, frontmatters, notesWithLinks,
        }: VaultMemoryUsage): Promise<string> => {
            memoryNotesWithLinks.set(notesWithLinks);
            memoryFiles.set(files);
            memoryBytes.set(bytes);
            memoryFrontmatters.set(frontmatters);

            return registry.metrics();
        },
    };
}
