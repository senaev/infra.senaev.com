import {
    mkdir, readdir, readFile, rename, rm, writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';

import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import { sanitizeFileName } from 'senaev-utils/src/utils/String/sanitizeFileName/sanitizeFileName';

import { logger } from './logger';
import { MEDIA_SERVER_HELPER_URL } from './mtlsServiceUrls';

type MediaServerHelperClient = Pick<MtlsClient, 'fetch'>;

const TORRENT_OUTBOX_DIR = '/torrent-outbox';
const RETRY_INTERVAL_MS = 5_000;
const DELIVERY_TIMEOUT_MS = 30_000;

type EnqueueTorrentFileInput = {
    buffer: Buffer;
    fileName: string;
};

export async function enqueueTorrentFile(input: EnqueueTorrentFileInput): Promise<string> {
    const id = randomUUID();
    const tempDir = join(TORRENT_OUTBOX_DIR, `.${id}.tmp`);
    const targetDir = join(TORRENT_OUTBOX_DIR, id);

    await mkdir(tempDir, { recursive: true });
    const fileName2 = sanitizeFileName(input.fileName);
    const joinedPath = join(tempDir, fileName2);

    await writeFile(joinedPath, input.buffer);
    await rename(tempDir, targetDir);

    return id;
}

/** Delivers the queued files through the mTLS client of media-server-helper until the shutdown. */
export async function startTorrentOutboxProcessor({
    client, subscribeShutdown,
}: {
    client: MediaServerHelperClient;
    subscribeShutdown: (close: () => void) => void;
}): Promise<void> {
    await mkdir(TORRENT_OUTBOX_DIR, { recursive: true });

    // Only to end the sleep between two passes at once.
    const sleepAbortController = new AbortController();

    subscribeShutdown(() => {
        sleepAbortController.abort();
    });
    void runTorrentOutboxProcessor(client, sleepAbortController.signal);
}

async function runTorrentOutboxProcessor(client: MediaServerHelperClient, signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
        try {
            await processTorrentOutbox(client);
            await setTimeout(RETRY_INTERVAL_MS, undefined, { signal });
        } catch (error) {
            if (signal.aborted) {
                return;
            }

            logger.error(error, '❌ Failed to process torrent outbox');
        }
    }
}

async function processTorrentOutbox(client: MediaServerHelperClient): Promise<void> {
    const entries = await readdir(TORRENT_OUTBOX_DIR, { withFileTypes: true });
    const itemNames = entries
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
        .map((entry) => entry.name)
        .sort();

    for (const itemName of itemNames) {
        await processTorrentOutboxItem(client, itemName);
    }
}

async function processTorrentOutboxItem(client: MediaServerHelperClient, itemName: string): Promise<void> {
    const itemDir = join(TORRENT_OUTBOX_DIR, itemName);
    const [fileName] = await readdir(itemDir);

    if (!fileName) {
        throw new Error(`Queued torrent item has no file: id=[${itemName}]`);
    }

    const joinedPath = join(itemDir, fileName);
    const payload = await readFile(joinedPath);

    logger.info({
        itemName,
        fileName,
    }, '📤 Sending queued torrent file to media-server-helper');

    const response = await client.fetch(`${MEDIA_SERVER_HELPER_URL}/torrent-files`, {
        method: 'POST',
        signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            fileName,
            contentBase64: payload.toString('base64'),
        }),
    });

    if (!response.ok) {
        throw new Error(`media-server-helper responded with status=[${response.status}] body=[${await response.text()}]`);
    }

    await rm(itemDir, {
        recursive: true,
        force: true,
    });
    logger.info({ itemName }, '✅ Delivered queued torrent file and removed outbox item');
}
