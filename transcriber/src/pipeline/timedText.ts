import type { Seconds } from 'senaev-utils/src/types/Time/Seconds';

/** Times are seconds from the start of the recording. */
export type TimeRange = {
    start: Seconds;
    end: Seconds;
};

/** A word of the speech-to-text result. */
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
