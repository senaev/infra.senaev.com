import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';

import { logger } from '../logger';
import type { VaultFileManager } from '../vault-store/VaultFileManager';
import type { VaultStore } from '../vault-store/VaultStore';

import { isSyncableNote } from './ignoredPaths';
import { loadPushedNoteHashes } from './pushedNoteHashes';
import { reconcileTrackedNotes } from './reconcileTrackedNotes';
import { reportSyncError } from './reportSyncError';
import { scanVaultForTrackedNotes } from './scanVaultForTrackedNotes';
import { syncNoteToTelegramPost } from './syncNoteToTelegramPost';
import { watchVaultForNoteChanges } from './watchVaultForNoteChanges';

/**
 * How often to look through the vault for changes the watcher failed to report.
 *
 * This is the only thing that reports the edits by `ob sync` to a note this service has written: that
 * write replaces the file through a rename, which detaches the watch from the path permanently,
 * so every later edit of that note arrives silently. The interval is therefore the worst-case
 * delay for any note carrying a post link, which is all of them.
 */
const RECONCILE_INTERVAL_MS = 15_000;

type SyncStore = Pick<VaultStore, 'createFileManagerForSource' | 'onChange'>;

/**
 * Runs reconcileTrackedNotes forever, one pass at a time.
 *
 * Passes never overlap: a vault large enough to take longer than the interval would otherwise
 * stack passes on top of each other, each one pushing the same notes.
 */
function startReconcileLoop({
    files, signal, track,
}: {
    files: VaultFileManager;
    signal: AbortSignal;
    track: (work: Promise<void>) => void;
}): () => void {
    const untrackedTimes = new Map<RelativePath, Milliseconds>();
    let running = false;

    const timer = setInterval(() => {
        if (signal.aborted) {
            return;
        }

        if (running) {
            logger.info('⏭ Previous reconcile still running, skipping this round');

            return;
        }

        running = true;
        const reconcileTask = reconcileTrackedNotes({
            files,
            untrackedTimes,
            signal,
        })
            .catch((error) => reportSyncError('Reconcile pass failed', error))
            .finally(() => {
                running = false;
            });

        track(reconcileTask);
    }, RECONCILE_INTERVAL_MS);

    return () => clearInterval(timer);
}

/**
 * Mirrors notes carrying a `telegram-post-clone` frontmatter key into the channel posts
 * they point at.
 *
 * Pushed hashes are loaded first, so a restart only pushes notes that changed while this
 * service was down instead of the whole vault.
 *
 * The watcher starts before the initial push so changes made during startup aren't missed;
 * any overlap collapses inside syncNoteToTelegramPost. The store also reports the changes that
 * this service makes itself, and it does not lose them as the watcher can. The initial push is sequential to
 * stay clear of Telegram's rate limits, and is a no-op for every note whose post already
 * matches, since Telegram answers identical content with "message is not modified".
 *
 * The reconcile loop starts last, once every note has a recorded mtime, so its first pass
 * has something to compare against instead of pushing the whole vault a second time.
 */
async function startTelegramPostSync({
    store, signal, track, own,
}: {
    store: SyncStore;
    signal: AbortSignal;
    track: (work: Promise<void>) => void;
    own: (stop: () => void) => void;
}): Promise<void> {
    if (signal.aborted) {
        return;
    }

    logger.info('🚀 Starting Telegram post sync');

    const files = store.createFileManagerForSource('telegram');

    await loadPushedNoteHashes(files);

    const syncChangedNote = (relativePath: RelativePath) => {
        if (!signal.aborted) {
            const syncTask = syncNoteToTelegramPost(files, relativePath);

            track(syncTask);
        }
    };
    const stopWatching = watchVaultForNoteChanges(syncChangedNote);

    own(stopWatching);

    const stopListening = store.onChange(({ path }) => {
        if (isSyncableNote(path)) {
            syncChangedNote(path);
        }
    });

    own(stopListening);

    const tracked = await scanVaultForTrackedNotes(files);

    for (const note of tracked) {
        if (signal.aborted) {
            return;
        }

        await syncNoteToTelegramPost(files, note.relativePath);
    }

    if (signal.aborted) {
        return;
    }

    const stopReconcileLoop = startReconcileLoop({
        files,
        signal,
        track,
    });

    own(stopReconcileLoop);

    logger.info(
        {
            tracked: tracked.length,
            reconcileIntervalMs: RECONCILE_INTERVAL_MS,
        },
        '✅ Telegram post sync ready'
    );
}

/** Fire-and-forget wrapper so a sync failure can never prevent the container starting. */
export function startTelegramPostSyncInBackground(store: SyncStore): { close: () => Promise<void> } {
    const controller = new AbortController();
    const { signal } = controller;
    const pending = new Set<Promise<void>>();
    const resources = new Set<() => void>();
    const stopScheduling = () => {
        for (const stop of resources) {
            stop();
        }

        resources.clear();
    };
    const track = (work: Promise<void>) => {
        pending.add(work);
        void work.then(() => pending.delete(work), () => pending.delete(work));
    };
    const own = (stop: () => void) => {
        if (signal.aborted) {
            stop();
        } else {
            resources.add(stop);
        }
    };

    signal.addEventListener('abort', stopScheduling, { once: true });
    const startTask = startTelegramPostSync({
        store,
        signal,
        track,
        own,
    }).catch(async (error) => {
        if (!signal.aborted) {
            await reportSyncError('Telegram post sync failed to start', error);
        }
    });

    track(startTask);

    return {
        close: async () => {
            controller.abort(new Error('Background sync stopping'));
            stopScheduling();
            signal.removeEventListener('abort', stopScheduling);
            await Promise.allSettled(pending);
        },
    };
}
