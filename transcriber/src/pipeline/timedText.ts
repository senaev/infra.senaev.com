/** Times are seconds from the start of the recording. */
export type TimeRange = {
    start: number;
    end: number;
};

/** Who speaks in a range, as speaker separation numbers the voices. */
export type SpeakerSegment = TimeRange & { speaker: number };

/** A word or a sentence of the speech-to-text result. */
export type TimedText = TimeRange & { text: string };

export function shiftTimedText(items: readonly TimedText[], offsetSeconds: number): TimedText[] {
    return items.map((item) => {
        return {
            ...item,
            start: item.start + offsetSeconds,
            end: item.end + offsetSeconds,
        };
    });
}
