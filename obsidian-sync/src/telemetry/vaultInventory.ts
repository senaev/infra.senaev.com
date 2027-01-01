import { posix } from 'node:path';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { isNameAllowedOnDevices } from 'senaev-utils/src/obsidianSync/isNameAllowedOnDevices';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import { isNotFoundError } from 'senaev-utils/src/utils/Error/isNotFoundError/isNotFoundError';
import type { WalkDirectoryError } from 'senaev-utils/src/utils/fs/walkDirectory/walkDirectory';
import { getObjectEntries } from 'senaev-utils/src/utils/Object/getObjectEntries/getObjectEntries';

import type { VaultFileManager } from '../vault-store/VaultFileManager';

/** With the hidden folders, they are not content of the vault, so the report skips them. */
const EXCLUDED_DIR_NAMES = new Set([
    'plugins',
    'node_modules',
]);
const KNOWN_TYPES = new Set([
    'md',
    'csv',
    'json',
    'canvas',
    'pdf',
    'png',
    'jpg',
    'jpeg',
    'gif',
    'webp',
    'svg',
    'bmp',
    'heic',
    'mp3',
    'm4a',
    'wav',
    'ogg',
    'mp4',
    'mov',
    'webm',
    'txt',
    'html',
    'css',
    'js',
    'ts',
    'yaml',
    'yml',
    'xml',
    'zip',
    'xlsx',
    'xls',
    'doc',
    'docx',
    'pptx',
]);

export const OVERSIZE_THRESHOLD_BYTES = 10_000_000;

export type VaultFileStat = { path: string; bytes: number; type: string };
export type VaultInventory = {
    scannedAt: number;
    totalFiles: number;
    totalBytes: number;
    byType: Record<string, { files: number; bytes: number }>;
    largest: VaultFileStat | null;
    oversizedFiles: number;
    /** Sorted files and folders whose own name some devices cannot save. */
    forbiddenNames: RelativePath[];
};

function isHidden(path: RelativePath): boolean {
    return posix.basename(path).startsWith('.');
}

function isContentFolder(path: RelativePath): boolean {
    const name = posix.basename(path);

    return !isHidden(path) && !EXCLUDED_DIR_NAMES.has(name);
}

function hasForbiddenName(path: RelativePath): boolean {
    const name = posix.basename(path);

    return !isNameAllowedOnDevices(name);
}

function fileType(path: RelativePath): string {
    const extension = posix.extname(path).slice(1).toLowerCase();

    if (!extension) {
        return 'no_extension';
    }

    if (KNOWN_TYPES.has(extension)) {
        return extension;
    }

    return 'other';
}

/** The bigger file wins; equal sizes go to the path that sorts first, so the result does not depend on the scan order. */
function isLarger(candidate: VaultFileStat, current: VaultFileStat | null): boolean {
    if (!current || candidate.bytes > current.bytes) {
        return true;
    }

    return candidate.bytes === current.bytes && candidate.path.localeCompare(current.path) < 0;
}

/** Only a folder that was removed during the scan may be missing from the counts. */
function throwUnlessRemoved({ path, error }: WalkDirectoryError): void {
    if (!isNotFoundError(error)) {
        throw new Error(`Could not read the folder "${path}"`, { cause: error });
    }
}

/** Reads metadata only. */
export async function scanVaultInventory(files: Pick<VaultFileManager, 'listWithStats'>): Promise<VaultInventory> {
    const {
        files: listedFiles, folders, errors,
    } = await files.listWithStats({
        folder: '',
        filters: {
            includeFolder: isContentFolder,
            includeFile: (path) => !isHidden(path),
        },
        execution: createCommandExecution(),
    });

    errors.forEach(throwUnlessRemoved);

    const paths = [
        ...folders,
        ...listedFiles.map(({ path }) => path),
    ];
    const result: VaultInventory = {
        scannedAt: Date.now() / 1000,
        totalFiles: 0,
        totalBytes: 0,
        byType: {},
        largest: null,
        oversizedFiles: 0,
        forbiddenNames: paths.filter(hasForbiddenName).sort((a, b) => a.localeCompare(b)),
    };

    for (const { path, size } of listedFiles) {
        const type = fileType(path);
        const stat: VaultFileStat = {
            path,
            bytes: size,
            type,
        };
        const aggregate = result.byType[type] ?? {
            files: 0,
            bytes: 0,
        };

        aggregate.files++;
        aggregate.bytes += size;
        result.byType[type] = aggregate;
        result.totalFiles++;
        result.totalBytes += size;
        if (size > OVERSIZE_THRESHOLD_BYTES) {
            result.oversizedFiles++;
        }

        if (isLarger(stat, result.largest)) {
            result.largest = stat;
        }
    }

    return result;
}

function escapeLabel(value: string): string {
    return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\n');
}

/** At most one path label in a metric (the largest file, the first forbidden name), never a series per file. */
export function renderVaultMetrics(inventory: VaultInventory): string {
    const lines = [
        '# HELP obsidian_vault_scan_success Whether the most recent inventory scan succeeded.',
        '# TYPE obsidian_vault_scan_success gauge',
        'obsidian_vault_scan_success 1',
        '# HELP obsidian_vault_last_scan_timestamp_seconds Time of the latest successful scan.',
        '# TYPE obsidian_vault_last_scan_timestamp_seconds gauge',
        `obsidian_vault_last_scan_timestamp_seconds ${inventory.scannedAt}`,
        '# HELP obsidian_vault_files_total Number of vault content files.',
        '# TYPE obsidian_vault_files_total gauge',
        `obsidian_vault_files_total ${inventory.totalFiles}`,
        '# HELP obsidian_vault_bytes_total Total bytes of vault content.',
        '# TYPE obsidian_vault_bytes_total gauge',
        `obsidian_vault_bytes_total ${inventory.totalBytes}`,
        '# HELP obsidian_vault_files_by_type Number of vault files grouped by extension.',
        '# TYPE obsidian_vault_files_by_type gauge',
        '# HELP obsidian_vault_bytes_by_type Bytes of vault files grouped by extension.',
        '# TYPE obsidian_vault_bytes_by_type gauge',
    ];

    for (const [
        type,
        group,
    ] of getObjectEntries(inventory.byType).sort(([a], [b]) => a.localeCompare(b))) {
        lines.push(`obsidian_vault_files_by_type{type="${type}"} ${group.files}`);
        lines.push(`obsidian_vault_bytes_by_type{type="${type}"} ${group.bytes}`);
    }

    lines.push(
        '# HELP obsidian_vault_largest_file_bytes Size of the largest vault file, labelled with its vault-relative path.',
        '# TYPE obsidian_vault_largest_file_bytes gauge'
    );
    if (inventory.largest) {
        lines.push(`obsidian_vault_largest_file_bytes{path="${escapeLabel(inventory.largest.path)}",type="${inventory.largest.type}"} ${inventory.largest.bytes}`);
    }

    lines.push(
        '# HELP obsidian_vault_oversized_files Files above the 10 MB early-warning threshold.',
        '# TYPE obsidian_vault_oversized_files gauge',
        `obsidian_vault_oversized_files ${inventory.oversizedFiles}`,
        '# HELP obsidian_vault_forbidden_names Files and folders with a name that some devices cannot save, labelled with the first path.',
        '# TYPE obsidian_vault_forbidden_names gauge'
    );

    const [firstForbiddenName] = inventory.forbiddenNames;

    if (firstForbiddenName !== undefined) {
        lines.push(`obsidian_vault_forbidden_names{path="${escapeLabel(firstForbiddenName)}"} ${inventory.forbiddenNames.length}`);
    }

    return `${lines.join('\n')}\n`;
}
