import type { RangeTuple } from 'senaev-utils/src/types/RangeTuple';
import type { Seconds } from 'senaev-utils/src/types/Time/Seconds';
import { mean } from 'senaev-utils/src/utils/Math/mean/mean';
import { excludeRanges } from 'senaev-utils/src/utils/Ranges/excludeRanges/excludeRanges';
import { mergeRanges } from 'senaev-utils/src/utils/Ranges/mergeRanges/mergeRanges';

import type { TimeRange } from './timedText';

/** Sorted, with the overlapping ranges merged: two speakers can talk at once. */
export function mergeTimeRanges(ranges: readonly TimeRange[]): TimeRange[] {
    const pairs = ranges.map(({ start, end }): RangeTuple<Seconds> => [
        start,
        end,
    ]);
    const merged = mergeRanges(pairs);

    return merged.map(([
        start,
        end,
    ]) => {
        return {
            start,
            end,
        };
    });
}

function findPauses(durationSeconds: Seconds, speech: readonly TimeRange[]): TimeRange[] {
    const mergedSpeech = mergeTimeRanges(speech).map(({ start, end }): RangeTuple<Seconds> => [
        start,
        end,
    ]);
    const pauses = excludeRanges([
        0,
        durationSeconds,
    ], mergedSpeech);

    return pauses.map(([
        start,
        end,
    ]) => {
        return {
            start,
            end,
        };
    });
}

/**
 * Splits the recording into parts of at most `maxChunkSeconds` for the speech-to-text API. Each
 * cut is in the middle of the longest pause in the last `searchSeconds` before the limit, so no
 * word is cut in two; without a pause there, it is at the limit.
 */
export function planChunks({
    durationSeconds, speech, maxChunkSeconds, searchSeconds,
}: {
    durationSeconds: Seconds;
    speech: readonly TimeRange[];
    maxChunkSeconds: Seconds;
    /** Less than `maxChunkSeconds`, so every chunk moves forward. */
    searchSeconds: Seconds;
}): TimeRange[] {
    const pauses = findPauses(durationSeconds, speech);
    const chunks: TimeRange[] = [];
    let start: Seconds = 0;

    while (durationSeconds - start > maxChunkSeconds) {
        const limit = start + maxChunkSeconds;
        const from = limit - searchSeconds;
        let best: TimeRange | undefined;

        for (const pause of pauses) {
            const overlap = {
                start: Math.max(pause.start, from),
                end: Math.min(pause.end, limit),
            };

            if (overlap.end - overlap.start > (best === undefined ? 0 : best.end - best.start)) {
                best = overlap;
            }
        }

        const cut = best === undefined
            ? limit
            : mean([
                best.start,
                best.end,
            ]);

        chunks.push({
            start,
            end: cut,
        });
        start = cut;
    }

    chunks.push({
        start,
        end: durationSeconds,
    });

    return chunks;
}
