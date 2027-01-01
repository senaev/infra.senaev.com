import type { Seconds } from 'senaev-utils/src/types/Time/Seconds';

/** Times are seconds from the start of the recording. */
export type TimeRange = {
    start: Seconds;
    end: Seconds;
};

/** Who speaks in a range, as speaker separation numbers the voices. */
export type SpeakerSegment = TimeRange & { speaker: number };

/** A word or a sentence of the speech-to-text result. */
export type TimedText = TimeRange & { text: string };

export function shiftTimedText<T extends TimedText>(items: readonly T[], offset: Seconds): T[] {
    return items.map((item) => {
        return {
            ...item,
            start: item.start + offset,
            end: item.end + offset,
        };
    });
}
