import type { Seconds } from 'senaev-utils/src/types/Time/Seconds';
import { mean } from 'senaev-utils/src/utils/Math/mean/mean';

import type { TimedText, TimeRange } from './timedText';

function middle({ start, end }: TimeRange): Seconds {
    return mean([
        start,
        end,
    ]);
}

function splitIntoTokens(text: string): string[] {
    return text.split(' ').filter((token) => token !== '');
}

/**
 * The words of a Whisper result with the punctuation of its sentences. Whisper gives the timing per
 * word, but without punctuation, and the punctuation only in the sentence texts. A sentence whose
 * words match its tokens one to one gives its tokens the times of its words; otherwise its words
 * stay as they are. A sentence without words is one piece, and so is a word outside all sentences.
 */
export function punctuatedWords({ segments, words }: { segments: readonly TimedText[]; words: readonly TimedText[] }): TimedText[] {
    if (words.length === 0) {
        return [...segments];
    }

    const sortedWords = [...words].sort((a, b) => a.start - b.start);
    const sortedSegments = [...segments].sort((a, b) => a.start - b.start);
    const pieces: TimedText[] = [];
    let next = 0;
    /** Moves the next words whose middle is before `limit` (or at it, when inclusive) into `target`. */
    const takeWordsBefore = ({
        limit, isInclusive, target,
    }: { limit: Seconds; isInclusive: boolean; target: TimedText[] }) => {
        for (let word = sortedWords[next]; word !== undefined; word = sortedWords[next]) {
            const time = middle(word);

            if (time > limit || (time === limit && !isInclusive)) {
                return;
            }

            target.push(word);
            next += 1;
        }
    };

    for (const segment of sortedSegments) {
        takeWordsBefore({
            limit: segment.start,
            isInclusive: false,
            target: pieces,
        });

        const inside: TimedText[] = [];

        takeWordsBefore({
            limit: segment.end,
            isInclusive: true,
            target: inside,
        });

        const tokens = splitIntoTokens(segment.text);

        if (inside.length === 0) {
            if (tokens.length > 0) {
                pieces.push({
                    ...segment,
                    text: tokens.join(' '),
                });
            }

            continue;
        }

        if (inside.length !== tokens.length) {
            pieces.push(...inside);
            continue;
        }

        inside.forEach((word, index) => {
            pieces.push({
                ...word,
                text: tokens[index] ?? word.text,
            });
        });
    }

    const wordsAfterSegments = sortedWords.slice(next);

    pieces.push(...wordsAfterSegments);

    return pieces.map((piece) => {
        return {
            ...piece,
            text: piece.text.trim(),
        };
    }).filter((piece) => piece.text !== '');
}
