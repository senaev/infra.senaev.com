import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import type { Seconds } from 'senaev-utils/src/types/Time/Seconds';
import { getUniqueValues } from 'senaev-utils/src/utils/Array/getUniqueValues/getUniqueValues';
import { mapGetOrSet } from 'senaev-utils/src/utils/Map/mapGetOrSet/mapGetOrSet';
import { mean } from 'senaev-utils/src/utils/Math/mean/mean';

import {
    shiftTimedText, type TimedText, type TimeRange,
} from './timedText';
import type { SpeakerWord, VoiceLabel } from './transcribeWithGemini';

// Gemini gives speaker labels for at most 15 minutes of audio per request.
const PART_SECONDS: Seconds = 15 * 60;
// Long enough for both voices to speak in it, so the labels of two parts can be matched.
const OVERLAP_SECONDS: Seconds = 60;
// Two parts give the same word slightly different times.
const SAME_WORD_SECONDS: Seconds = 1;

/** A word with its voice numbered for the whole recording. */
export type NumberedWord = TimedText & { speaker: PositiveInteger };

/** A voice of the whole recording, numbered from 0 as the parts are joined. */
type Voice = number;

type JoinedWord = TimedText & { speaker: Voice };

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

/** A word that both parts heard in their overlap. */
type SameWord = { previous: JoinedWord; next: SpeakerWord };

/**
 * Pairs each word of the next part with the closest word of the previous part with the same text,
 * each word in one pair at most: two voices can say the same short word a moment apart.
 */
function findSameWords({ previous, next }: { previous: readonly JoinedWord[]; next: readonly SpeakerWord[] }): SameWord[] {
    const paired = new Set<JoinedWord>();

    return next.flatMap((word) => {
        const text = normalize(word.text);
        let same: JoinedWord | undefined;

        for (const candidate of previous) {
            const distance = Math.abs(candidate.start - word.start);

            if (text === '' || paired.has(candidate) || distance > SAME_WORD_SECONDS) {
                continue;
            }

            if (normalize(candidate.text) !== text) {
                continue;
            }

            if (same === undefined || distance < Math.abs(same.start - word.start)) {
                same = candidate;
            }
        }

        if (same === undefined) {
            return [];
        }

        paired.add(same);

        return [
            {
                previous: same,
                next: word,
            },
        ];
    });
}

/**
 * The voice of the previous part for each label of the next one: the voice that said the same
 * words most often. Each voice takes one label at most.
 */
function matchSpeakers(sameWords: readonly SameWord[]): Map<VoiceLabel, Voice> {
    const votes = new Map<VoiceLabel, Map<Voice, number>>();

    for (const { previous, next } of sameWords) {
        const empty = new Map<Voice, number>();
        const labelVotes = mapGetOrSet(votes, next.speaker, empty);

        labelVotes.set(previous.speaker, (labelVotes.get(previous.speaker) ?? 0) + 1);
    }

    const ranked = [...votes].flatMap(([
        label,
        labelVotes,
    ]) => [...labelVotes].map(([
        voice,
        count,
    ]) => {
        return {
            label,
            voice,
            count,
        };
    }));
    const matches = new Map<VoiceLabel, Voice>();
    const taken = new Set<Voice>();

    ranked.sort((a, b) => b.count - a.count);

    for (const { label, voice } of ranked) {
        if (!matches.has(label) && !taken.has(voice)) {
            matches.set(label, voice);
            taken.add(voice);
        }
    }

    return matches;
}

/**
 * Adds to the matches the labels that no words matched, each paired with a voice of the previous
 * part that was not matched either, in the order in which they first speak: one person can talk
 * through the whole overlap while the other is silent. A label stays a new voice only when no such
 * voice is left.
 */
function pairSilentVoices({
    matches, previous, next,
}: { matches: ReadonlyMap<VoiceLabel, Voice>; previous: readonly JoinedWord[]; next: readonly SpeakerWord[] }): Map<VoiceLabel, Voice> {
    const matchedVoices = new Set(matches.values());
    const previousVoices = previous.map(({ speaker }) => speaker);
    const silentVoices = getUniqueValues(previousVoices).filter((voice) => !matchedVoices.has(voice));
    const nextLabels = next.map(({ speaker }) => speaker);
    const silentLabels = getUniqueValues(nextLabels).filter((label) => !matches.has(label));
    const paired = new Map(matches);

    for (const [
        index,
        label,
    ] of silentLabels.entries()) {
        const voice = silentVoices[index];

        if (voice !== undefined) {
            paired.set(label, voice);
        }
    }

    return paired;
}

/**
 * Where each part ends and the next one begins: at the word both heard nearest to the middle of the
 * overlap, so that word comes once even if the parts give it slightly different times. Without
 * such a word, both cut at the middle.
 */
function findSeam({ sameWords, middle }: { sameWords: readonly SameWord[]; middle: Seconds }): { previousEnd: Seconds; nextStart: Seconds } {
    let seam = {
        previousEnd: middle,
        nextStart: middle,
    };
    let bestDistance = Infinity;

    for (const { previous, next } of sameWords) {
        const distance = Math.abs(previous.start - middle);

        if (distance < bestDistance) {
            bestDistance = distance;
            seam = {
                previousEnd: previous.start,
                nextStart: next.start,
            };
        }
    }

    return seam;
}

/**
 * Joins the words of overlapping parts into one recording. Gemini numbers the voices anew in each
 * part, so the labels of a part are matched to the voices of the previous one by the words both
 * heard in the overlap, then to the voices that were silent in it; a label left over is a new
 * voice. The overlap comes from the previous
 * part up to its middle and from the next part after it: Gemini mixes up voices most near the edges
 * of a part. The voices are numbered from 1 in the order in which they first speak.
 */
export function joinParts(parts: ReadonlyArray<{ range: TimeRange; words: readonly SpeakerWord[] }>): NumberedWord[] {
    const [
        first,
        ...rest
    ] = parts;

    if (first === undefined) {
        return [];
    }

    let voices = 0;
    /** Gives each label its matched voice, or a new one. */
    const numberVoices = (words: readonly SpeakerWord[], matches: Map<VoiceLabel, Voice>) => words.map((word) => {
        const speaker = mapGetOrSet(matches, word.speaker, voices);

        voices = Math.max(voices, speaker + 1);

        return {
            ...word,
            speaker,
        };
    });
    const firstWords = shiftTimedText(first.words, first.range.start);
    let previous = {
        range: first.range,
        words: numberVoices(firstWords, new Map()),
    };
    let joined = previous.words;

    for (const part of rest) {
        const shifted = shiftTimedText(part.words, part.range.start);
        const sameWords = findSameWords({
            previous: previous.words,
            next: shifted,
        });
        const matches = pairSilentVoices({
            matches: matchSpeakers(sameWords),
            previous: previous.words,
            next: shifted,
        });
        const numbered = numberVoices(shifted, matches);
        const { previousEnd, nextStart } = findSeam({
            sameWords,
            middle: mean([
                part.range.start,
                previous.range.end,
            ]),
        });
        const before = joined.filter((word) => word.start < previousEnd);
        const after = numbered.filter((word) => word.start >= nextStart);

        joined = [
            ...before,
            ...after,
        ];
        previous = {
            range: part.range,
            words: numbered,
        };
    }

    const order = new Map<Voice, PositiveInteger>();

    return joined.map((word) => {
        return {
            ...word,
            speaker: mapGetOrSet(order, word.speaker, order.size + 1 as PositiveInteger),
        };
    });
}
