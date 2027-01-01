import {
    describe, expect, it,
} from 'vitest';

import { joinParts, planParts } from './joinParts';
import type { SpeakerWord } from './transcribeWithGemini';

function word({
    text, start, speaker,
}: { text: string; start: number; speaker: string }): SpeakerWord {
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
            word({
                text: 'Hello,',
                start: 10,
                speaker: 'spk:1',
            }),
            word({
                text: 'hi.',
                start: 20,
                speaker: 'spk:0',
            }),
            word({
                text: 'How',
                start: 70,
                speaker: 'spk:1',
            }),
            word({
                text: 'are',
                start: 71,
                speaker: 'spk:1',
            }),
            word({
                text: 'you?',
                start: 85,
                speaker: 'spk:0',
            }),
            word({
                text: 'Fine.',
                start: 95,
                speaker: 'spk:0',
            }),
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
                word({
                    text: 'how',
                    start: 10.3,
                    speaker: 'spk:0',
                }),
                word({
                    text: 'are',
                    start: 11.2,
                    speaker: 'spk:0',
                }),
                word({
                    text: 'you',
                    start: 25.4,
                    speaker: 'spk:1',
                }),
                word({
                    text: 'fine',
                    start: 35,
                    speaker: 'spk:1',
                }),
                word({
                    text: 'Bye.',
                    start: 60,
                    speaker: 'spk:0',
                }),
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

    it('gives a label without a match the voice that was silent in the overlap', () => {
        // Only the first voice speaks in the overlap; the second one speaks again after it.
        const second = {
            range: {
                start: 60,
                end: 160,
            },
            words: [
                word({
                    text: 'How',
                    start: 10,
                    speaker: 'spk:0',
                }),
                word({
                    text: 'are',
                    start: 11,
                    speaker: 'spk:0',
                }),
                word({
                    text: 'Excuse',
                    start: 50,
                    speaker: 'spk:2',
                }),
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
            speaker: 2,
        });
    });

    it('numbers a label as a new voice when every voice of the previous part is matched', () => {
        const second = {
            range: {
                start: 60,
                end: 160,
            },
            words: [
                word({
                    text: 'How',
                    start: 10,
                    speaker: 'spk:0',
                }),
                word({
                    text: 'are',
                    start: 11,
                    speaker: 'spk:0',
                }),
                word({
                    text: 'you?',
                    start: 25,
                    speaker: 'spk:1',
                }),
                word({
                    text: 'Excuse',
                    start: 50,
                    speaker: 'spk:2',
                }),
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

    it('keeps a word once when the parts put it on both sides of the middle of the overlap', () => {
        const before = {
            range: {
                start: 0,
                end: 100,
            },
            words: [
                word({
                    text: 'one',
                    start: 70,
                    speaker: 'spk:0',
                }),
                word({
                    text: 'two',
                    start: 79.8,
                    speaker: 'spk:0',
                }),
            ],
        };
        const after = {
            range: {
                start: 60,
                end: 160,
            },
            words: [
                word({
                    text: 'two',
                    start: 20.2,
                    speaker: 'spk:0',
                }),
                word({
                    text: 'three',
                    start: 30,
                    speaker: 'spk:0',
                }),
            ],
        };

        const joined = joinParts([
            before,
            after,
        ]);
        const texts = joined.map(({ text }) => text);

        expect(texts).toEqual([
            'one',
            'two',
            'three',
        ]);
    });

    it('matches a word that two voices say a moment apart to each voice once', () => {
        const before = {
            range: {
                start: 0,
                end: 100,
            },
            words: [
                word({
                    text: 'Hello.',
                    start: 10,
                    speaker: 'spk:0',
                }),
                word({
                    text: 'Hi.',
                    start: 20,
                    speaker: 'spk:1',
                }),
                word({
                    text: 'Yes.',
                    start: 69.2,
                    speaker: 'spk:0',
                }),
                word({
                    text: 'Yes.',
                    start: 69.8,
                    speaker: 'spk:1',
                }),
            ],
        };
        const after = {
            range: {
                start: 60,
                end: 160,
            },
            words: [
                word({
                    text: 'Yes.',
                    start: 9.2,
                    speaker: 'spk:1',
                }),
                word({
                    text: 'Yes.',
                    start: 9.8,
                    speaker: 'spk:0',
                }),
                word({
                    text: 'Later.',
                    start: 50,
                    speaker: 'spk:0',
                }),
            ],
        };

        const joined = joinParts([
            before,
            after,
        ]);
        const words = spoken(joined);

        expect(words).toEqual([
            {
                text: 'Hello.',
                start: 10,
                speaker: 1,
            },
            {
                text: 'Hi.',
                start: 20,
                speaker: 2,
            },
            {
                text: 'Yes.',
                start: 69.2,
                speaker: 1,
            },
            {
                text: 'Yes.',
                start: 69.8,
                speaker: 2,
            },
            {
                text: 'Later.',
                start: 110,
                speaker: 2,
            },
        ]);
    });
});
