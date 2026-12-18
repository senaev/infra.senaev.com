import type { RangeTuple } from 'senaev-utils/src/types/RangeTuple';
import type { Seconds } from 'senaev-utils/src/types/Time/Seconds';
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
    const pauses: TimeRange[] = [];
    let previousEnd: Seconds = 0;
    const mergedSpeech = mergeTimeRanges(speech);

    for (const range of mergedSpeech) {
        if (range.start > previousEnd) {
            pauses.push({
                start: previousEnd,
                end: range.start,
            });
        }

        previousEnd = Math.max(previousEnd, range.end);
    }

    if (durationSeconds > previousEnd) {
        pauses.push({
            start: previousEnd,
            end: durationSeconds,
        });
    }

    return pauses;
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

        const cut = best === undefined ? limit : (best.start + best.end) / 2;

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
