import {
    describe, expect, it,
} from 'vitest';

import { joinParts, planParts } from './joinParts';
import type { SpeakerWord } from './transcribeWithGemini';

function word(text: string, start: number, speaker: string): SpeakerWord {
    return {
        text,
        start,
        end: start + 0.5,
        speaker,
    };
}

function spoken(words: ReadonlyArray<{ text: string; start: number; speaker: number }>) {
    return words.map(({
        text, start, speaker,
    }) => {
        return {
            text,
            start,
            speaker,
        };
    });
}

describe('planParts', () => {
    it('cuts a long recording into 15-minute parts that overlap by a minute', () => {
        const parts = planParts(36 * 60);

        expect(parts).toEqual([
            {
                start: 0,
                end: 900,
            },
            {
                start: 840,
                end: 1740,
            },
            {
                start: 1680,
                end: 2160,
            },
        ]);
    });

    it('keeps a short recording in one part', () => {
        const parts = planParts(100);

        expect(parts).toEqual([
            {
                start: 0,
                end: 100,
            },
        ]);
    });
});

describe('joinParts', () => {
    const first = {
        range: {
            start: 0,
            end: 100,
        },
        words: [
            word('Hello,', 10, 'spk:1'),
            word('hi.', 20, 'spk:0'),
            word('How', 70, 'spk:1'),
            word('are', 71, 'spk:1'),
            word('you?', 85, 'spk:0'),
            word('Fine.', 95, 'spk:0'),
        ],
    };

    it('matches the voices of the next part by the words both parts heard in the overlap', () => {
        const second = {
            range: {
                start: 60,
                end: 160,
            },
            words: [
                // The same words as the first part, with slightly different times and swapped labels.
                word('how', 10.3, 'spk:0'),
                word('are', 11.2, 'spk:0'),
                word('you', 25.4, 'spk:1'),
                word('fine', 35, 'spk:1'),
                word('Bye.', 60, 'spk:0'),
            ],
        };

        const joined = joinParts([
            first,
            second,
        ]);
        const words = spoken(joined);

        expect(words).toEqual([
            {
                text: 'Hello,',
                start: 10,
                speaker: 1,
            },
            {
                text: 'hi.',
                start: 20,
                speaker: 2,
            },
            {
                text: 'How',
                start: 70,
                speaker: 1,
            },
            {
                text: 'are',
                start: 71,
                speaker: 1,
            },
            // From the second part: the middle of the overlap is at 80 s.
            {
                text: 'you',
                start: 85.4,
                speaker: 2,
            },
            {
                text: 'fine',
                start: 95,
                speaker: 2,
            },
            {
                text: 'Bye.',
                start: 120,
                speaker: 1,
            },
        ]);
    });

    it('numbers a label without a match as a new voice', () => {
        const second = {
            range: {
                start: 60,
                end: 160,
            },
            words: [
                word('How', 10, 'spk:0'),
                word('are', 11, 'spk:0'),
                word('Excuse', 50, 'spk:2'),
            ],
        };

        const joined = joinParts([
            first,
            second,
        ]);
        const last = joined.at(-1);

        expect(last).toMatchObject({
            text: 'Excuse',
            start: 110,
            speaker: 3,
        });
    });
});
