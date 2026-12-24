import { logger } from '../logger';
import type { VaultFileManager } from '../vault-store/VaultFileManager';

import { collectVaultMarkdownFiles } from './collectVaultMarkdownFiles';
import { type NoteTracking, readNoteTracking } from './readNoteTracking';
import { setTrackedNote, type TrackedNote } from './trackedNotes';

/** Walks the vault once at startup and registers every note carrying the tracking key. */
export async function scanVaultForTrackedNotes(files: VaultFileManager): Promise<TrackedNote[]> {
    logger.info('🔍 Scanning vault for tracked notes');

    const markdownFiles = await collectVaultMarkdownFiles(files);

    const tracked: TrackedNote[] = [];

    for (const { path: relativePath } of markdownFiles) {
        let result: NoteTracking | null;

        try {
            result = await readNoteTracking(files, relativePath);
        } catch (error) {
            logger.warn({
                err: error,
                relativePath,
            }, '⚠️ Could not read note, the first reconcile tries again');
            continue;
        }

        if (result === null) {
            continue;
        }

        setTrackedNote(result.tracked);
        tracked.push(result.tracked);
        logger.info(
            {
                relativePath,
                targets: result.tracked.targets.map((entry) => entry.link),
            },
            '📌 Tracking note'
        );
    }

    logger.info(
        {
            scanned: markdownFiles.length,
            tracked: tracked.length,
        },
        '✅ Vault scan complete'
    );

    return tracked;
}
