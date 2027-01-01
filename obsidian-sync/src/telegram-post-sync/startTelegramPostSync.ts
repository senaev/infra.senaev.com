import { logger } from '../logger';
import { isSyncedNote } from '../vault-store/listSyncedNotes';
import type { VaultStore } from '../vault-store/VaultStore';

import { findTrackedNotes } from './findTrackedNotes';
import { loadPushedNoteHashes } from './pushedNoteHashes';
import { reportSyncError } from './reportSyncError';
import { syncNoteToTelegramPost } from './syncNoteToTelegramPost';

type SyncStore = Pick<VaultStore, 'createFileManagerForSource' | 'onChange'>;

/**
 * Mirrors notes carrying a `telegram-post-clone` frontmatter key into the channel posts
 * they point at.
 *
 * Pushed hashes are loaded first, so a restart only pushes notes that changed while this
 * service was down instead of the whole vault.
 *
 * Listening to the store starts before the initial push so changes made during startup aren't missed;
 * any overlap collapses inside syncNoteToTelegramPost. The initial push is sequential to
 * stay clear of Telegram's rate limits, and is a no-op for every note whose post already
 * matches, since Telegram answers identical content with "message is not modified".
 */
async function startTelegramPostSync({
    store, signal, track,
}: {
    store: SyncStore;
    signal: AbortSignal;
    track: (work: Promise<void>) => void;
}): Promise<void> {
    logger.info('🚀 Starting Telegram post sync');

    const files = store.createFileManagerForSource('telegram');

    await loadPushedNoteHashes(files);

    if (signal.aborted) {
        return;
    }

    const stopListening = store.onChange(({ path }) => {
        if (isSyncedNote(path)) {
            const syncTask = syncNoteToTelegramPost(files, path);

            track(syncTask);
        }
    });

    signal.addEventListener('abort', stopListening, { once: true });

    const trackedPaths = await findTrackedNotes(files);

    for (const relativePath of trackedPaths) {
        if (signal.aborted) {
            return;
        }

        await syncNoteToTelegramPost(files, relativePath);
    }

    logger.info({ tracked: trackedPaths.length }, '✅ Telegram post sync ready');
}

/** Fire-and-forget wrapper so a sync failure can never prevent the container starting. */
export function startTelegramPostSyncInBackground(store: SyncStore): { close: () => Promise<void> } {
    const controller = new AbortController();
    const { signal } = controller;
    const pending = new Set<Promise<void>>();
    const track = (work: Promise<void>) => {
        pending.add(work);
        void work.then(() => pending.delete(work), () => pending.delete(work));
    };

    const startTask = startTelegramPostSync({
        store,
        signal,
        track,
    }).catch(async (error) => {
        if (!signal.aborted) {
            await reportSyncError('Telegram post sync failed to start', error);
        }
    });

    track(startTask);

    return {
        close: async () => {
            controller.abort(new Error('Background sync stopping'));
            await Promise.allSettled(pending);
        },
    };
}
