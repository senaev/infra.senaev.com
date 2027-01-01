import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import type { Seconds } from 'senaev-utils/src/types/Time/Seconds';

import type { NumberedWord } from './joinParts';

export type DialogueTurn = {
    /** From 1, in the order in which the voices first speak. */
    speaker: PositiveInteger;
    start: Seconds;
    text: string;
};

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
