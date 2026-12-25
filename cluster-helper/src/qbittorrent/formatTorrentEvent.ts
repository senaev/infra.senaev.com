import {
    escapeTelegramMarkdown,
    telegramBold,
    telegramLink,
} from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';
import { formatBytes } from 'senaev-utils/src/types/Bytes/formatBytes/formatBytes';

export interface TorrentEvent {
    event: 'torrent_added' | 'torrent_finished';
    name: string;
    category: string;
    tags: string;
    contentPath: string;
    rootPath: string;
    savePath: string;
    fileCount: string;
    sizeBytes: string;
    tracker: string;
}

export function isTorrentEvent(value: unknown): value is TorrentEvent {
    if (typeof value !== 'object' || value === null || !('event' in value)) {
        return false;
    }

    return value.event === 'torrent_added' || value.event === 'torrent_finished';
}

function extractTrackerDomain(tracker: string): string {
    try {
        return new URL(tracker).hostname;
    } catch {
        return tracker;
    }
}

function formatTorrentAdded(event: TorrentEvent, domain: string): string {
    const lines: string[] = [`🚀 ${telegramBold('Началась загрузка:')} ${escapeTelegramMarkdown(event.name)}`];

    const telegramLinkResult = telegramLink({
        text: 'Отслеживать',
        url: `https://qbittorrent.${domain}/`,
    });

    lines.push(telegramLinkResult);
    lines.push('');

    const size = Number(event.sizeBytes);
    const fileCount = Number(event.fileCount);
    const details: string[] = [];

    if (!isNaN(size) && size > 0) {
        const bytes = formatBytes(size);

        details.push(bytes);
    }

    if (!isNaN(fileCount) && fileCount > 0) {
        details.push(`${fileCount} file${fileCount > 1 ? 's' : ''}`);
    }

    if (details.length > 0) {
        lines.push(`💾 ${details.join(' · ')}`);
    }

    if (event.tracker) {
        const trackerDomain = extractTrackerDomain(event.tracker);

        lines.push(`🌐 ${escapeTelegramMarkdown(trackerDomain)}`);
    }

    return lines.join('\n');
}

function formatTorrentFinished(event: TorrentEvent, domain: string): string {
    return [
        `🏁 ${telegramBold('Загрузка завершена:')} ${escapeTelegramMarkdown(event.name)}`,
        telegramLink({
            text: 'Смотреть',
            url: `https://jellyfin.${domain}/`,
        }),
        telegramLink({
            text: 'Скачать',
            url: `https://filebrowser.${domain}/files/downloads/completed/`,
        }),
    ].join('\n');
}

/** `domain` is the domain of the media workspace, for the links to its web interfaces. */
export function formatTorrentEvent(event: TorrentEvent, domain: string): string {
    if (event.event === 'torrent_finished') {
        return formatTorrentFinished(event, domain);
    }

    return formatTorrentAdded(event, domain);
}
