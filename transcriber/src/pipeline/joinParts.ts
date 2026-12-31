import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import type { Seconds } from 'senaev-utils/src/types/Time/Seconds';
import { mapGetOrSet } from 'senaev-utils/src/utils/Map/mapGetOrSet/mapGetOrSet';
import { mean } from 'senaev-utils/src/utils/Math/mean/mean';

import type { TimedText, TimeRange } from './timedText';
import type { SpeakerWord } from './transcribeWithGemini';

// Gemini gives speaker labels for at most 15 minutes of audio per request.
const PART_SECONDS: Seconds = 15 * 60;
// Long enough for both voices to speak in it, so the labels of two parts can be matched.
const OVERLAP_SECONDS: Seconds = 60;
// Two parts give the same word slightly different times.
const SAME_WORD_SECONDS: Seconds = 1;

/** A word with its voice numbered for the whole recording. */
export type NumberedWord = TimedText & { speaker: PositiveInteger };

type JoinedWord = TimedText & { speaker: number };

/** Parts of at most 15 minutes, each starting one minute before the end of the previous one. */
export function planParts(durationSeconds: Seconds): TimeRange[] {
    const parts: TimeRange[] = [];

    for (let start: Seconds = 0; ; start += PART_SECONDS - OVERLAP_SECONDS) {
        const end = Math.min(start + PART_SECONDS, durationSeconds);

        parts.push({
            start,
            end,
        });

        if (end === durationSeconds) {
            return parts;
        }
    }
}

function normalize(text: string): string {
    const lowerCase = text.toLowerCase();

    return lowerCase.replace(/[^\p{L}\p{N}]/gu, '');
}

/**
 * The voice of the previous part for each label of the next one: the voice whose words in the
 * overlap are the same words at the same time most often. Each voice takes one label at most.
 */
function matchSpeakers({ previous, next }: { previous: readonly JoinedWord[]; next: readonly SpeakerWord[] }): Map<string, number> {
    const votes = new Map<string, number>();

    for (const word of next) {
        const text = normalize(word.text);
        const same = previous.find((candidate) => text !== '' && normalize(candidate.text) === text && Math.abs(candidate.start - word.start) <= SAME_WORD_SECONDS);

        if (same !== undefined) {
            const key = JSON.stringify([
                word.speaker,
                same.speaker,
            ]);

            votes.set(key, (votes.get(key) ?? 0) + 1);
        }
    }

    const matches = new Map<string, number>();
    const taken = new Set<number>();
    const ranked = [...votes].sort(([
        , a,
    ], [
        , b,
    ]) => b - a);

    for (const [key] of ranked) {
        const [
            label,
            speaker,
        ] = JSON.parse(key) as [string, number];

        if (!matches.has(label) && !taken.has(speaker)) {
            matches.set(label, speaker);
            taken.add(speaker);
        }
    }

    return matches;
}

/**
 * Joins the words of overlapping parts into one recording. Gemini numbers the voices anew in each
 * part, so the labels of a part are matched to the voices of the previous one by the words both
 * heard in the overlap; a label without a match is a new voice. The words of the overlap come from
 * the previous part before its middle and from the next part after it: Gemini mixes up voices most
 * near the edges of a part. The voices are numbered from 1 in the order in which they first speak.
 */
export function joinParts(parts: ReadonlyArray<{ range: TimeRange; words: readonly SpeakerWord[] }>): NumberedWord[] {
    let joined: JoinedWord[] = [];
    let previous: { range: TimeRange; words: JoinedWord[] } | undefined;
    let voices = 0;

    for (const { range, words } of parts) {
        const shifted = words.map((word) => {
            return {
                ...word,
                start: word.start + range.start,
                end: word.end + range.start,
            };
        });
        const matches = previous === undefined
            ? new Map<string, number>()
            : matchSpeakers({
                previous: previous.words,
                next: shifted,
            });
        const numbered = shifted.map((word) => {
            const speaker = mapGetOrSet(matches, word.speaker, voices);

            voices = Math.max(voices, speaker + 1);

            return {
                ...word,
                speaker,
            };
        });
        const cut = previous === undefined
            ? range.start
            : mean([
                range.start,
                previous.range.end,
            ]);
        const before = joined.filter((word) => word.start < cut);
        const after = numbered.filter((word) => word.start >= cut);

        joined = [
            ...before,
            ...after,
        ];
        previous = {
            range,
            words: numbered,
        };
    }

    const order = new Map<number, PositiveInteger>();

    return joined.map((word) => {
        return {
            ...word,
            speaker: mapGetOrSet(order, word.speaker, order.size + 1 as PositiveInteger),
        };
    });
}
