import { patchApply, patchMake } from 'diff-match-patch-es';

import type { UnsignedInteger } from '../types/Number/UnsignedInteger';
import { MILLISECONDS_IN_MINUTE } from '../types/Time/const';
import type { Milliseconds } from '../types/Time/Milliseconds';
import type { UnixTimeMs } from '../types/Time/UnixTimeMs';

/** A note this new is probably today's daily note, created from the template on two devices. */
const NEW_FILE_AGE: Milliseconds = 3 * MILLISECONDS_IN_MINUTE;

export type MarkdownMerge =
    | { result: 'take_server_version' }
    | { result: 'keep_local_version' }
    /** `droppedPieces`: how many pieces of the local change found no place in the server text. */
    | { result: 'merged'; text: string; droppedPieces: UnsignedInteger };

/**
 * Applies the local change of a note, from `baseText` to the local text, to the server text.
 *
 * A piece goes to the most similar place near its old one. So when the server no longer has that
 * place, the piece is dropped, or it changes a similar line nearby and is not counted.
 */
export function mergeMarkdown({
    baseText, local, server, now,
}: {
    /** The last synced version. Empty when there is none, i.e. both sides created the note. */
    baseText: string;
    local: { text: string; createdAt: UnixTimeMs; modifiedAt: UnixTimeMs };
    server: { text: string; modifiedAt: UnixTimeMs };
    now: UnixTimeMs;
}): MarkdownMerge {
    if (local.text === '') {
        return { result: 'take_server_version' };
    }

    if (server.text === '' || server.text === local.text || server.text === baseText) {
        return { result: 'keep_local_version' };
    }

    if (baseText === '') {
        const isNew = Math.abs(now - local.createdAt) < NEW_FILE_AGE;

        if (isNew || server.modifiedAt > local.modifiedAt) {
            return { result: 'take_server_version' };
        }

        return { result: 'keep_local_version' };
    }

    const patches = patchMake(baseText, local.text);
    const [
        text,
        applied,
    ] = patchApply(patches, server.text) as [string, boolean[]];

    return {
        result: 'merged',
        text,
        droppedPieces: applied.filter((isApplied) => !isApplied).length,
    };
}
