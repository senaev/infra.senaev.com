import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import type { Seconds } from 'senaev-utils/src/types/Time/Seconds';
import { mapGetOrSet } from 'senaev-utils/src/utils/Map/mapGetOrSet/mapGetOrSet';
import { mean } from 'senaev-utils/src/utils/Math/mean/mean';
import { getDistanceToRange } from 'senaev-utils/src/utils/Ranges/getDistanceToRange/getDistanceToRange';

import type { NumberedWord } from './joinParts';
import type { SpeakerSegment, TimedText } from './timedText';

export type DialogueTurn = {
    /** From 1, in the order in which the voices first speak. */
    speaker: PositiveInteger;
    start: Seconds;
    text: string;
};

function distance(segment: SpeakerSegment, time: Seconds): Seconds {
    // Negative after the segment.
    const signed = getDistanceToRange([
        segment.start,
        segment.end,
    ], time);

    return Math.abs(signed);
}

/**
 * The speaker of a moment: the shortest segment around it, since a short one inside a long one is
 * an interjection over the other voice. Between segments, the nearest one.
 */
export function findSpeakerAt(segments: readonly SpeakerSegment[], time: Seconds): number | undefined {
    let best: SpeakerSegment | undefined;

    for (const segment of segments) {
        if (best === undefined) {
            best = segment;
            continue;
        }

        const bestDistance = distance(best, time);
        const segmentDistance = distance(segment, time);

        if (segmentDistance < bestDistance) {
            best = segment;
        } else if (segmentDistance === bestDistance && segment.end - segment.start < best.end - best.start) {
            best = segment;
        }
    }

    return best?.speaker;
}

/** Gives each piece of text the speaker of its middle and joins the pieces of a speaker into turns. */
export function buildDialogue({ pieces, segments }: { pieces: readonly TimedText[]; segments: readonly SpeakerSegment[] }): DialogueTurn[] {
    const numbers = new Map<number, PositiveInteger>();
    const turns: DialogueTurn[] = [];

    for (const piece of [...pieces].sort((a, b) => a.start - b.start)) {
        const middle = mean([
            piece.start,
            piece.end,
        ]);
        const rawSpeaker = findSpeakerAt(segments, middle) ?? 0;
        // A new voice gets the next number.
        const speaker = mapGetOrSet(numbers, rawSpeaker, numbers.size + 1 as PositiveInteger);

        const last = turns.at(-1);

        if (last?.speaker === speaker) {
            last.text = `${last.text} ${piece.text}`;
            continue;
        }

        turns.push({
            speaker,
            start: piece.start,
            text: piece.text,
        });
    }

    return turns;
}

/** Joins the consecutive words of a voice into one turn. */
export function groupTurns(words: readonly NumberedWord[]): DialogueTurn[] {
    const turns: DialogueTurn[] = [];

    for (const word of words) {
        const last = turns.at(-1);

        if (last?.speaker === word.speaker) {
            last.text = `${last.text} ${word.text}`;
            continue;
        }

        turns.push({
            speaker: word.speaker,
            start: word.start,
            text: word.text,
        });
    }

    return turns;
}

function formatTimestamp(totalSeconds: Seconds): string {
    const wholeSeconds = Math.floor(totalSeconds);
    const seconds = Math.max(0, wholeSeconds);
    const parts = [
        Math.floor(seconds / 3600),
        Math.floor(seconds % 3600 / 60),
        seconds % 60,
    ];

    return parts.map((part) => {
        const text = String(part);

        return text.padStart(2, '0');
    }).join(':');
}

/** One line per turn: `[hh:mm:ss] Speaker 1: text`. */
export function formatDialogue(turns: readonly DialogueTurn[]): string {
    return turns.map(({
        speaker, start, text,
    }) => `[${formatTimestamp(start)}] Speaker ${speaker}: ${text}`).join('\n');
}
