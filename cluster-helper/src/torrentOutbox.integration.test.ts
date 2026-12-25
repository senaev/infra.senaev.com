import { readdir } from 'node:fs/promises';

import type { MtlsFetch } from 'senaev-utils/src/utils/mtls/mtlsClient';
import {
    expect, it, vi,
} from 'vitest';

import { enqueueTorrentFile, startTorrentOutboxProcessor } from './torrentOutbox';

const mocks = vi.hoisted(() => {
    return { sleep: vi.fn<() => Promise<void>>() };
});

vi.mock('node:timers/promises', () => {
    return { setTimeout: mocks.sleep };
});
vi.mock('./logger', () => {
    return {
        logger: {
            info: vi.fn(),
            error: vi.fn(),
        },
    };
});

function waitForever<T>(): Promise<T> {
    return new Promise(() => undefined);
}

function startProcessor(workspaceName: string, fetch: MtlsFetch): Promise<void> {
    return startTorrentOutboxProcessor({
        workspaceName,
        client: { fetch },
        subscribeShutdown: () => undefined,
    });
}

it('delivers a file only to the server of its workspace, also when another server is unreachable', async () => {
    const firstRequest = Promise.withResolvers<void>();
    const secondPass = Promise.withResolvers<void>();
    const secondResponse = new Response();
    const fetchFirst = vi.fn<MtlsFetch>(() => {
        firstRequest.resolve();

        // Never answers, as a server that is offline.
        return waitForever();
    });
    const fetchSecond = vi.fn<MtlsFetch>().mockResolvedValue(secondResponse);

    // A processor sleeps only after it has gone through its whole queue.
    mocks.sleep.mockImplementation(() => {
        secondPass.resolve();

        return waitForever();
    });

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
    await startProcessor('first', fetchFirst);
    await startProcessor('second', fetchSecond);
    await Promise.all([
        firstRequest.promise,
        secondPass.promise,
    ]);

    const firstQueue = await readdir('/persistent-state/torrent-outbox/first');
    const secondQueue = await readdir('/persistent-state/torrent-outbox/second');
    const secondBody = String(fetchSecond.mock.calls[0]?.[1]?.body);
    const secondFile: unknown = JSON.parse(secondBody);

    expect(firstQueue).toHaveLength(1);
    expect(secondQueue).toEqual([]);
    expect(fetchFirst).toHaveBeenCalledOnce();
    expect(fetchSecond).toHaveBeenCalledOnce();
    expect(secondFile).toEqual({
        fileName: 'second.torrent',
        contentBase64: Buffer.from('second content').toString('base64'),
    });
});
