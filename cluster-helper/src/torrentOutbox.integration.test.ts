import { readdir } from 'node:fs/promises';

import {
    afterEach, expect, it, vi,
} from 'vitest';

import { enqueueTorrentFile, startTorrentOutboxProcessor } from './torrentOutbox';

vi.mock('./logger', () => {
    return {
        logger: {
            info: vi.fn(),
            error: vi.fn(),
        },
    };
});

const closers: (() => void)[] = [];

afterEach(() => {
    closers.splice(0).forEach((close) => close());
});

function startProcessor(workspaceName: string, fetchHelper: () => Promise<Response>) {
    const fetch = vi.fn<(path: string, init?: { body?: unknown }) => Promise<Response>>(fetchHelper);

    return {
        fetch,
        started: startTorrentOutboxProcessor({
            workspaceName,
            client: { fetch } as unknown as Parameters<typeof startTorrentOutboxProcessor>[0]['client'],
            subscribeShutdown: (close) => closers.push(close),
        }),
    };
}

it('delivers a file only to the server of its workspace, also when another server is unreachable', async () => {
    await enqueueTorrentFile({
        workspaceName: 'first',
        buffer: Buffer.from('first content'),
        fileName: 'first.torrent',
    });
    await enqueueTorrentFile({
        workspaceName: 'second',
        buffer: Buffer.from('second content'),
        fileName: 'second.torrent',
    });

    // Never answers, as a server that is offline.
    const first = startProcessor('first', () => new Promise(() => undefined));
    const second = startProcessor('second', () => {
        const response = new Response();

        return Promise.resolve(response);
    });

    await Promise.all([
        first.started,
        second.started,
    ]);
    await vi.waitFor(async () => {
        const left = await readdir('/persistent-state/torrent-outbox/second');

        expect(left).toEqual([]);
    }, { interval: 1 });

    const firstQueue = await readdir('/persistent-state/torrent-outbox/first');
    const secondBody = String(second.fetch.mock.calls[0]?.[1]?.body);
    const secondFile: unknown = JSON.parse(secondBody);

    expect(firstQueue).toHaveLength(1);
    expect(first.fetch).toHaveBeenCalledOnce();
    expect(second.fetch).toHaveBeenCalledOnce();
    expect(secondFile).toEqual({
        fileName: 'second.torrent',
        contentBase64: Buffer.from('second content').toString('base64'),
    });
});
