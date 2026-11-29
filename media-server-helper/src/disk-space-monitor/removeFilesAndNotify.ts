import { rmdir, unlink } from 'fs/promises';
import {
    dirname, relative, sep,
} from 'path';

import { formatUtcDateTime } from 'senaev-utils/src/utils/Date/formatUtcDateTime/formatUtcDateTime';
import {
    telegramBold, telegramCode, telegramCodeBlock,
} from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';
import { formatBytes } from 'senaev-utils/src/types/Bytes/formatBytes/formatBytes';
import { createTelegramRichMessage } from 'senaev-utils/src/utils/TelegramApi/createTelegramRichMessage';

import { TG_MEDIA_SERVER_CHAT_ID, TG_TOKEN_SENAEV_COM_BOT } from '../env';
import { logger } from '../logger';

import { type FileToRemove } from './getFilesToRemove';

/**
 * Sends a Rich Markdown notification to the media-server chat.
 * Long directory listings are split into multiple complete rich messages.
 */
async function sendCleanupNotification(message: string): Promise<void> {
    logger.info({ characters: message.length }, '📤 Sending disk cleanup notification');

    await createTelegramRichMessage({
        markdown: message,
        chatId: TG_MEDIA_SERVER_CHAT_ID,
        token: TG_TOKEN_SENAEV_COM_BOT,
        media: [],
    });

    logger.info('✅ Disk cleanup notification sent');
}

function buildFileLine(file: FileToRemove): string {
    return [
        file.name,
        formatBytes(file.size, { fractionDigits: 2 }),
        `(${formatUtcDateTime(new Date(file.createdAtMs))})`,
    ].join(' ');
}

type RemovedFilesTreeNode = {
    directories: Map<string, RemovedFilesTreeNode>;
    files: FileToRemove[];
};

function createTreeNode(): RemovedFilesTreeNode {
    return {
        directories: new Map<string, RemovedFilesTreeNode>(),
        files: [],
    };
}

function getCommonPathPrefix(paths: string[]): string {
    if (paths.length === 0) {
        return '';
    }

    const firstPath = paths[0];

    if (firstPath === undefined) {
        return '';
    }

    const restPaths = paths.slice(1);
    const firstSegments = firstPath.split(sep).filter(Boolean);
    let commonSegmentCount = firstSegments.length;

    for (const path of restPaths) {
        const segments = path.split(sep).filter(Boolean);

        commonSegmentCount = Math.min(commonSegmentCount, segments.length);

        for (let index = 0; index < commonSegmentCount; index += 1) {
            if (segments[index] !== firstSegments[index]) {
                commonSegmentCount = index;
                break;
            }
        }
    }

    if (commonSegmentCount === 0) {
        return sep;
    }

    return `${sep}${firstSegments.slice(0, commonSegmentCount).join(sep)}`;
}

function buildRemovedFilesTree(removedFiles: FileToRemove[]): {
    rootPath: string;
    tree: RemovedFilesTreeNode;
} {
    const mappedItems = removedFiles.map((file) => {
        return dirname(file.path);
    });
    const rootPath = getCommonPathPrefix(mappedItems);
    const tree = createTreeNode();

    for (const file of removedFiles) {
        const relativePath = relative(rootPath, file.path);
        const pathSegments = relativePath.split(sep).filter(Boolean);
        let currentNode = tree;

        for (const segment of pathSegments.slice(0, -1)) {
            let nextNode = currentNode.directories.get(segment);

            if (!nextNode) {
                nextNode = createTreeNode();
                currentNode.directories.set(segment, nextNode);
            }

            currentNode = nextNode;
        }

        currentNode.files.push(file);
    }

    return {
        rootPath,
        tree,
    };
}

function renderRemovedFilesTree(node: RemovedFilesTreeNode, prefix = ''): string[] {
    const directoryEntries = [...node.directories.entries()].sort(([left], [right]) => {
        return left.localeCompare(right);
    });
    const fileEntries = [...node.files].sort((left, right) => {
        return left.path.localeCompare(right.path);
    });
    const entriesCount = directoryEntries.length + fileEntries.length;
    const lines: string[] = [];
    let entryIndex = 0;

    for (const [
        directoryName,
        childNode,
    ] of directoryEntries) {
        entryIndex += 1;
        const isLastEntry = entryIndex === entriesCount;
        const branchPrefix = isLastEntry ? '└── ' : '├── ';
        const childPrefix = `${prefix}${isLastEntry ? '    ' : '│   '}`;

        lines.push(`${prefix}${branchPrefix}${directoryName}/`);
        const renderRemovedFilesTreeResult = renderRemovedFilesTree(childNode, childPrefix);

        lines.push(...renderRemovedFilesTreeResult);
    }

    for (const file of fileEntries) {
        entryIndex += 1;
        const isLastEntry = entryIndex === entriesCount;
        const branchPrefix = isLastEntry ? '└── ' : '├── ';

        lines.push(`${prefix}${branchPrefix}${buildFileLine(file)}`);
    }

    return lines;
}

export async function sendRemovalNotification({
    removedFiles,
    bytesToRemove,
    removedBytes,
    occupiedPercentBefore,
    occupiedPercentAfter,
    totalBytes,
    usedBytesBefore,
    usedBytesAfter,
}: {
    removedFiles: FileToRemove[];
    removedBytes: number;
    bytesToRemove: number;
    occupiedPercentBefore: number;
    occupiedPercentAfter: number;
    totalBytes: number;
    usedBytesBefore: number;
    usedBytesAfter: number;
}): Promise<void> {
    const summaryLines = [
        telegramBold('🗑️ Media Server Cleanup'),
        '',
        `${telegramBold('Removed files:')} ${removedFiles.length}`,
        `${telegramBold('Removed size:')} ${formatBytes(removedBytes, { fractionDigits: 2 })}`,
        `${telegramBold('Requested size:')} ${formatBytes(bytesToRemove, { fractionDigits: 2 })}`,
        `${telegramBold('Disk used before:')} ${formatBytes(usedBytesBefore, { fractionDigits: 2 })} (${occupiedPercentBefore.toFixed(2)}%)`,
        `${telegramBold('Disk used after:')} ${formatBytes(usedBytesAfter, { fractionDigits: 2 })} (${occupiedPercentAfter.toFixed(2)}%)`,
        `${telegramBold('Total disk size:')} ${formatBytes(totalBytes, { fractionDigits: 2 })}`,
    ];
    const { rootPath, tree } = buildRemovedFilesTree(removedFiles);
    const treeLines = [
        `${rootPath}/`,
        ...renderRemovedFilesTree(tree),
    ];
    const joinedPath = treeLines.join('\n');
    const fileLines = [
        telegramBold('Removed:'),
        telegramCodeBlock(joinedPath),
    ];
    const message = [
        ...summaryLines,
        '',
        ...fileLines,
    ].join('\n');

    await sendCleanupNotification(message);
}

export async function sendManualCleanupRequiredNotification({
    bytesToRemove,
    removableBytes,
    totalBytes,
    usedBytes,
    occupiedPercent,
}: {
    bytesToRemove: number;
    removableBytes: number;
    totalBytes: number;
    usedBytes: number;
    occupiedPercent: number;
}): Promise<void> {
    const bytes = formatBytes(bytesToRemove, { fractionDigits: 2 });
    const bytes2 = formatBytes(removableBytes, { fractionDigits: 2 });
    const bytes3 = formatBytes(usedBytes, { fractionDigits: 2 });
    const bytes4 = formatBytes(totalBytes, { fractionDigits: 2 });
    const message = [
        telegramBold('⚠️ Manual cleanup required'),
        '',
        'Automatic cleanup could not free enough space.',
        `${telegramBold('Needed to remove:')} ${telegramCode(bytes)}`,
        `${telegramBold('Can remove automatically:')} ${telegramCode(bytes2)}`,
        `${telegramBold('Disk used now:')} ${telegramCode(bytes3)} (${occupiedPercent.toFixed(2)}%)`,
        `${telegramBold('Total disk size:')} ${telegramCode(bytes4)}`,
        '❗️❗️❗️ Please free additional space manually.',
    ].join('\n');

    await sendCleanupNotification(message);
}

export async function removeFiles(filesToRemove: FileToRemove[]): Promise<void> {
    for (const file of filesToRemove) {
        await unlink(file.path);
        logger.info({
            path: file.path,
            sizeBytes: file.size,
        }, '🗑️ Removed file');
        try {
            const directory = dirname(file.path);

            await rmdir(directory);
            logger.info({ path: dirname(file.path) }, '🗑️ Removed empty folder');
        } catch {
            // Ignore directories that still contain files or cannot be removed.
        }
    }
}
