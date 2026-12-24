import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';

import { logger } from '../logger';
import type { VaultFileManager } from '../vault-store/VaultFileManager';

import { collectVaultMarkdownFiles } from './collectVaultMarkdownFiles';
import { type NoteTracking, readNoteTracking } from './readNoteTracking';
import { syncNoteToTelegramPost } from './syncNoteToTelegramPost';
import { deleteTrackedNote, getTrackedNote } from './trackedNotes';

/**
 * Looks through the vault and pushes every tracked note whose file changed since its last push.
 *
 * Needed because the watcher cannot be trusted to report every change. Replacing a file through
 * a rename detaches the inotify watch from the path permanently, after which in-place writes to
 * it — which is how `ob sync` applies downloaded notes — arrive silently. The vault store
 * replaces a file on every write, so every note this service has ever written to is deaf from
 * that moment on.
 *
 * The watcher therefore provides latency, and this provides the guarantee. Notes whose mtime
 * has not moved are skipped, so a quiet vault costs one readdir per folder and one stat per note.
 * `untrackedTimes` keeps the mtime of the notes that are not tracked from one pass to the next.
 *
 * Note that a note whose push failed is not retried here: the failed push still records the
 * new mtime, so reconcile treats it as done. That is deliberate — publishing is guarded
 * against repeats, and retrying a permanently broken note every minute would turn one
 * failure into an endless stream of error messages. Editing the note retries it.
 */
export async function reconcileTrackedNotes({
    files, untrackedTimes, signal,
}: {
    files: VaultFileManager;
    untrackedTimes: Map<RelativePath, Milliseconds>;
    signal: AbortSignal;
}): Promise<void> {
    const markdownFiles = await collectVaultMarkdownFiles(files);

    let resynced = 0;

    for (const { path: relativePath, modifiedAt } of markdownFiles) {
        if (signal.aborted) {
            return;
        }

        const mtimeMs = modifiedAt.getTime();
        const previous = getTrackedNote(relativePath);
        const knownMtimeMs = previous?.mtimeMs ?? untrackedTimes.get(relativePath);

        if (knownMtimeMs === mtimeMs) {
            continue;
        }

        let result: NoteTracking | null;

        try {
            result = await readNoteTracking(files, relativePath);
        } catch (error) {
            // Its time is not kept, so the next pass reads the note again.
            logger.warn({
                err: error,
                relativePath,
            }, '⚠️ Could not read note, trying again in the next pass');
            continue;
        }

        if (result === null) {
            untrackedTimes.set(relativePath, mtimeMs);

            if (deleteTrackedNote(relativePath)) {
                logger.info(
                    { relativePath },
                    '🚫 Note is no longer tracked, leaving the post as is'
                );
            }

            continue;
        }

        untrackedTimes.delete(relativePath);
        logger.info(
            {
                relativePath,
                known: previous !== undefined,
            },
            '🔁 Reconcile found a note the watcher did not report'
        );
        if (signal.aborted) {
            return;
        }

        await syncNoteToTelegramPost(files, relativePath);
        resynced += 1;
    }

    if (resynced > 0) {
        logger.info({ resynced }, '✅ Reconcile pushed notes the watcher missed');
    }
}
