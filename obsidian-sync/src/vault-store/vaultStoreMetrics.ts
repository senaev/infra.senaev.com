import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import type { Seconds } from 'senaev-utils/src/types/Time/Seconds';
import { getObjectEntries } from 'senaev-utils/src/utils/Object/getObjectEntries/getObjectEntries';

/** The part of the service that uses the vault, as a metric label. */
export type VaultSource =
    | 'mcp'
    | 'telegram'
    | 'reminders'
    | 'diary'
    | 'short_links'
    | 'job_search'
    | 'milestones'
    | 'public_files';

export type VaultWriteOperation = 'create' | 'replace' | 'remove';

type Counter = {
    help: string;
    /** The value of each series, by its rendered labels. */
    series: Map<string, number>;
};

function createCounter(help: string): Counter {
    return {
        help,
        series: new Map(),
    };
}

function add({
    counter, labels, value,
}: { counter: Counter; labels: string; value: number }): void {
    counter.series.set(labels, (counter.series.get(labels) ?? 0) + value);
}

/** Counters of the vault store in the Prometheus text format, without file paths in the labels. */
export function createVaultStoreMetrics() {
    const counters = {
        obsidian_vault_store_reads_total: createCounter('Files read from the vault.'),
        obsidian_vault_store_read_bytes_total: createCounter('Bytes read from the vault.'),
        obsidian_vault_store_writes_total: createCounter('Files created, replaced or removed in the vault.'),
        obsidian_vault_store_written_bytes_total: createCounter('Bytes written to the vault.'),
        obsidian_vault_store_unchanged_writes_total: createCounter('Writes skipped because the file already had this content.'),
        obsidian_vault_store_conflicts_total: createCounter('Writes refused because the file was not the expected version.'),
        obsidian_vault_store_disk_seconds_total: createCounter('Time spent reading and writing files on the disk.'),
    };

    return {
        recordRead: ({
            source, bytes, seconds,
        }: { source: VaultSource; bytes: Bytes; seconds: Seconds }): void => {
            add({
                counter: counters.obsidian_vault_store_reads_total,
                labels: `source="${source}"`,
                value: 1,
            });
            add({
                counter: counters.obsidian_vault_store_read_bytes_total,
                labels: `source="${source}"`,
                value: bytes,
            });
            add({
                counter: counters.obsidian_vault_store_disk_seconds_total,
                labels: 'operation="read"',
                value: seconds,
            });
        },
        recordWrite: ({
            source, operation, bytes, seconds,
        }: {
            source: VaultSource;
            operation: VaultWriteOperation;
            bytes: Bytes;
            seconds: Seconds;
        }): void => {
            add({
                counter: counters.obsidian_vault_store_writes_total,
                labels: `source="${source}",operation="${operation}"`,
                value: 1,
            });
            add({
                counter: counters.obsidian_vault_store_written_bytes_total,
                labels: `source="${source}"`,
                value: bytes,
            });
            add({
                counter: counters.obsidian_vault_store_disk_seconds_total,
                labels: `operation="${operation}"`,
                value: seconds,
            });
        },
        recordUnchangedWrite: (source: VaultSource): void => {
            add({
                counter: counters.obsidian_vault_store_unchanged_writes_total,
                labels: `source="${source}"`,
                value: 1,
            });
        },
        recordConflict: (source: VaultSource): void => {
            add({
                counter: counters.obsidian_vault_store_conflicts_total,
                labels: `source="${source}"`,
                value: 1,
            });
        },
        render: (): string => {
            const lines = getObjectEntries(counters).flatMap(([
                name,
                { help, series },
            ]) => [
                `# HELP ${name} ${help}`,
                `# TYPE ${name} counter`,
                ...[...series].map(([
                    labels,
                    value,
                ]) => `${name}{${labels}} ${value}`),
            ]);

            return `${lines.join('\n')}\n`;
        },
    };
}
