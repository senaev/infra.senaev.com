import { posix } from 'node:path';

import { Gauge, Registry } from 'prom-client';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { isNameAllowedOnDevices } from 'senaev-utils/src/obsidianSync/isNameAllowedOnDevices';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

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

export const OVERSIZE_THRESHOLD_BYTES: Bytes = 10_000_000;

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

/**
 * Metrics of the content of the vault in the Prometheus text format. Each call counts from zero in new gauges.
 * At most one path label in a metric (the largest file, the first forbidden name), never a series per file.
 */
export async function renderVaultInventory(vaultFiles: Pick<VaultFileManager, 'list'>): Promise<string> {
    const registry = new Registry();
    const registers = [registry];
    const filesTotal = new Gauge({
        name: 'obsidian_vault_files_total',
        help: 'Number of vault content files.',
        registers,
    });
    const bytesTotal = new Gauge({
        name: 'obsidian_vault_bytes_total',
        help: 'Total bytes of vault content.',
        registers,
    });
    const filesByType = new Gauge({
        name: 'obsidian_vault_files_by_type',
        help: 'Number of vault files grouped by extension.',
        labelNames: ['type'],
        registers,
    });
    const bytesByType = new Gauge({
        name: 'obsidian_vault_bytes_by_type',
        help: 'Bytes of vault files grouped by extension.',
        labelNames: ['type'],
        registers,
    });
    const largestFileBytes = new Gauge({
        name: 'obsidian_vault_largest_file_bytes',
        help: 'Size of the largest vault file, labelled with its vault-relative path.',
        labelNames: [
            'path',
            'type',
        ],
        registers,
    });
    const oversizedFiles = new Gauge({
        name: 'obsidian_vault_oversized_files',
        help: 'Files above the 10 MB early-warning threshold.',
        registers,
    });
    const forbiddenNames = new Gauge({
        name: 'obsidian_vault_forbidden_names',
        help: 'Files and folders with a name that some devices cannot save, labelled with the first path.',
        labelNames: ['path'],
        registers,
    });

    const { files, folders } = await vaultFiles.list({
        folder: '',
        filters: {
            includeFolder: isContentFolder,
            includeFile: (path) => !isHidden(path),
        },
        execution: createCommandExecution(),
    });

    for (const { path, size } of files) {
        const type = fileType(path);

        filesTotal.inc();
        bytesTotal.inc(size);
        filesByType.inc({ type });
        bytesByType.inc({ type }, size);

        if (size > OVERSIZE_THRESHOLD_BYTES) {
            oversizedFiles.inc();
        }
    }

    // Equal sizes go to the path that sorts first, so the label does not change between the scrapes.
    const [largest] = files.toSorted((a, b) => b.size - a.size || a.path.localeCompare(b.path));

    if (largest !== undefined) {
        const { path, size } = largest;

        largestFileBytes.set({
            path,
            type: fileType(path),
        }, size);
    }

    const paths = [
        ...folders,
        ...files.map(({ path }) => path),
    ];
    const forbiddenPaths = paths.filter(hasForbiddenName).sort((a, b) => a.localeCompare(b));
    const [firstForbiddenPath] = forbiddenPaths;

    if (firstForbiddenPath !== undefined) {
        forbiddenNames.set({ path: firstForbiddenPath }, forbiddenPaths.length);
    }

    return await registry.metrics();
}
