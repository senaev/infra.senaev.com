import {
    describe, expect, it,
} from 'vitest';

import { formatTorrentEvent, TorrentEvent } from './formatTorrentEvent';

function buildEvent(overrides: Partial<TorrentEvent> = {}): TorrentEvent {
    return {
        event: 'torrent_added',
        name: 'Some Release',
        category: 'movies',
        tags: '',
        contentPath: '/downloads/some-release',
        rootPath: '/downloads',
        savePath: '/downloads/completed',
        fileCount: '3',
        sizeBytes: '1073741824',
        tracker: 'https://tracker.example.com/announce',
        ...overrides,
    };
}

describe('formatTorrentEvent', () => {
    // The result is sent to Telegram as Rich Markdown, so an unescaped character in a
    // torrent name would break the message rather than merely look wrong.
    it('escapes Markdown in the torrent name', () => {
        const event = buildEvent({ name: 'Tom & Jerry <1940>' });
        const text = formatTorrentEvent(event, 'media.test');

        expect(text).toContain('Tom & Jerry \\<1940\\>');
        expect(text).not.toContain('<1940>');
    });

    it('escapes the ampersand before the other entities', () => {
        const event = buildEvent({ name: '&<' });
        const text = formatTorrentEvent(event, 'media.test');

        expect(text).toContain('&\\<');
        expect(text).not.toContain('&amp;lt;');
    });

    it('reports size and file count for a started download', () => {
        const event = buildEvent();
        const text = formatTorrentEvent(event, 'media.test');

        expect(text).toContain('🚀 **Началась загрузка:** Some Release');
        expect(text).toContain('1.0 GB · 3 files');
    });

    it('uses the singular form for a single file', () => {
        const event = buildEvent({ fileCount: '1' });
        const text = formatTorrentEvent(event, 'media.test');

        expect(text).toContain('1 file');
        expect(text).not.toContain('1 files');
    });

    it('omits the details line when size and file count are unusable', () => {
        const event = buildEvent({
            fileCount: 'not-a-number',
            sizeBytes: '0',
        });
        const text = formatTorrentEvent(event, 'media.test');

        expect(text).not.toContain('💾');
    });

    it('shows only the tracker hostname', () => {
        const event = buildEvent();
        const text = formatTorrentEvent(event, 'media.test');

        expect(text).toContain('🌐 tracker\\.example\\.com');
    });

    // qBittorrent reports pseudo-trackers such as "** [DHT] **", which are not URLs.
    it('falls back to the raw tracker value when it is not a URL', () => {
        const event = buildEvent({ tracker: '** [DHT] **' });
        const text = formatTorrentEvent(event, 'media.test');

        expect(text).toContain('🌐 \\*\\* \\[DHT\\] \\*\\*');
    });

    it('renders the finished template instead of the download details', () => {
        const event = buildEvent({ event: 'torrent_finished' });
        const text = formatTorrentEvent(event, 'media.test');

        expect(text).toContain('🏁 **Загрузка завершена:** Some Release');
        expect(text).not.toContain('💾');
    });

    it('links to the web interfaces on the domain of the media workspace', () => {
        const added = buildEvent();
        const finished = buildEvent({ event: 'torrent_finished' });
        const addedText = formatTorrentEvent(added, 'media.test');
        const finishedText = formatTorrentEvent(finished, 'media.test');

        expect(addedText).toContain('https://qbittorrent.media.test/');
        expect(finishedText).toContain('https://jellyfin.media.test/');
        expect(finishedText).toContain('https://filebrowser.media.test/files/downloads/completed/');
    });
});
