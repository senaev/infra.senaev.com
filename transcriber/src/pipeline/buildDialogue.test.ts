import {
    describe, expect, it,
} from 'vitest';

import {
    buildDialogue, findSpeakerAt, formatDialogue,
} from './buildDialogue';

const SEGMENTS = [
    {
        start: 0,
        end: 10,
        speaker: 4,
    },
    // An interjection of another voice over the first one.
    {
        start: 4,
        end: 5,
        speaker: 2,
    },
    {
        start: 12,
        end: 20,
        speaker: 2,
    },
];

describe('findSpeakerAt', () => {
    it('prefers the shortest segment around the moment', () => {
        const interjection = findSpeakerAt(SEGMENTS, 4.5);
        const outer = findSpeakerAt(SEGMENTS, 3);

        expect(interjection).toBe(2);
        expect(outer).toBe(4);
    });

    it('takes the nearest segment between segments', () => {
        const between = findSpeakerAt(SEGMENTS, 11.5);
        const none = findSpeakerAt([], 1);

        expect(between).toBe(2);
        expect(none).toBeUndefined();
    });
});

describe('buildDialogue', () => {
    it('joins the words of a speaker and numbers the voices by their first turn', () => {
        const turns = buildDialogue({
            segments: SEGMENTS,
            pieces: [
                {
                    start: 1,
                    end: 2,
                    text: 'How',
                },
                {
                    start: 2,
                    end: 3,
                    text: 'are you?',
                },
                {
                    start: 13,
                    end: 14,
                    text: 'Fine.',
                },
            ],
        });

        expect(turns).toEqual([
            {
                speaker: 1,
                start: 1,
                text: 'How are you?',
            },
            {
                speaker: 2,
                start: 13,
                text: 'Fine.',
            },
        ]);
    });

    it('gives all text to one speaker when no voice was found', () => {
        const turns = buildDialogue({
            segments: [],
            pieces: [
                {
                    start: 0,
                    end: 1,
                    text: 'Hello.',
                },
            ],
        });

        expect(turns).toEqual([
            {
                speaker: 1,
                start: 0,
                text: 'Hello.',
            },
        ]);
    });
});

describe('formatDialogue', () => {
    it('writes one line per turn with its start time', () => {
        const text = formatDialogue([
            {
                speaker: 1,
                start: 3.7,
                text: 'Hi.',
            },
            {
                speaker: 2,
                start: 3725,
                text: 'Hello.',
            },
        ]);

        expect(text).toBe('[00:00:03] Speaker 1: Hi.\n[01:02:05] Speaker 2: Hello.');
    });
});
