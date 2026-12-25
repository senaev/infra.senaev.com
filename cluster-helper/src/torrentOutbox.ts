import {
    mkdir, readdir, readFile, rename, rm, writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';

import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import { sanitizeFileName } from 'senaev-utils/src/utils/String/sanitizeFileName/sanitizeFileName';

import { logger } from './logger';

type MediaServerHelperClient = Pick<MtlsClient, 'fetch'>;

/** Has one directory for each media workspace, so an unreachable server does not block the others. */
const TORRENT_OUTBOX_DIR = '/persistent-state/torrent-outbox';
const RETRY_INTERVAL_MS = 5_000;
const DELIVERY_TIMEOUT_MS = 30_000;

type EnqueueTorrentFileInput = {
    workspaceName: string;
    buffer: Buffer;
    fileName: string;
};

export async function enqueueTorrentFile(input: EnqueueTorrentFileInput): Promise<string> {
    const id = randomUUID();
    const outboxDir = join(TORRENT_OUTBOX_DIR, input.workspaceName);
    const tempDir = join(outboxDir, `.${id}.tmp`);
    const targetDir = join(outboxDir, id);

    await mkdir(tempDir, { recursive: true });
    const fileName2 = sanitizeFileName(input.fileName);
    const joinedPath = join(tempDir, fileName2);

    await writeFile(joinedPath, input.buffer);
    await rename(tempDir, targetDir);

    return id;
}

/**
 * Delivers the queued files of one media workspace through the mTLS client of its
 * media-server-helper until the shutdown.
 */
export async function startTorrentOutboxProcessor({
    workspaceName, client, subscribeShutdown,
}: {
    workspaceName: string;
    client: MediaServerHelperClient;
    subscribeShutdown: (close: () => void) => void;
}): Promise<void> {
    const outboxDir = join(TORRENT_OUTBOX_DIR, workspaceName);

    await mkdir(outboxDir, { recursive: true });

    // Only to end the sleep between two passes at once.
    const sleepAbortController = new AbortController();

    subscribeShutdown(() => {
        sleepAbortController.abort();
    });
    void runTorrentOutboxProcessor({
        outboxDir,
        client,
        signal: sleepAbortController.signal,
    });
}

async function runTorrentOutboxProcessor({
    outboxDir, client, signal,
}: {
    outboxDir: string;
    client: MediaServerHelperClient;
    signal: AbortSignal;
}): Promise<void> {
    while (!signal.aborted) {
        try {
            await processTorrentOutbox(client, outboxDir);
            await setTimeout(RETRY_INTERVAL_MS, undefined, { signal });
        } catch (error) {
            if (signal.aborted) {
                return;
            }

            logger.error(error, '❌ Failed to process torrent outbox');
        }
    }
}

async function processTorrentOutbox(client: MediaServerHelperClient, outboxDir: string): Promise<void> {
    const entries = await readdir(outboxDir, { withFileTypes: true });
    const itemNames = entries
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
        .map((entry) => entry.name)
        .sort();

    for (const itemName of itemNames) {
        const itemDir = join(outboxDir, itemName);

        await processTorrentOutboxItem(client, itemDir);
    }
}

async function processTorrentOutboxItem(client: MediaServerHelperClient, itemDir: string): Promise<void> {
    const [fileName] = await readdir(itemDir);

    if (!fileName) {
        throw new Error(`Queued torrent item has no file: directory=[${itemDir}]`);
    }

    const joinedPath = join(itemDir, fileName);
    const payload = await readFile(joinedPath);

    logger.info({
        itemDir,
        fileName,
    }, '📤 Sending queued torrent file to media-server-helper');

    const response = await client.fetch('/torrent-files', {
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
    logger.info({ itemDir }, '✅ Delivered queued torrent file and removed outbox item');
}
