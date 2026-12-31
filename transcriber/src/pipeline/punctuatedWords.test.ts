import {
    describe, expect, it,
} from 'vitest';

import { punctuatedWords } from './punctuatedWords';

describe('punctuatedWords', () => {
    it('gives the words the punctuation of their sentence', () => {
        const pieces = punctuatedWords({
            segments: [
                {
                    start: 0,
                    end: 2,
                    text: ' Hello, world.',
                },
            ],
            words: [
                {
                    start: 0,
                    end: 0.8,
                    text: 'Hello',
                },
                {
                    start: 1,
                    end: 1.8,
                    text: 'world',
                },
            ],
        });

        expect(pieces).toEqual([
            {
                start: 0,
                end: 0.8,
                text: 'Hello,',
            },
            {
                start: 1,
                end: 1.8,
                text: 'world.',
            },
        ]);
    });

    it('keeps the words when they do not match the tokens of their sentence', () => {
        const pieces = punctuatedWords({
            segments: [
                {
                    start: 0,
                    end: 2,
                    text: 'It is 5 p.m.',
                },
            ],
            words: [
                {
                    start: 0,
                    end: 1,
                    text: 'It',
                },
                {
                    start: 1,
                    end: 2,
                    text: 'is',
                },
            ],
        });

        const texts = pieces.map(({ text }) => text);

        expect(texts).toEqual([
            'It',
            'is',
        ]);
    });

    it('keeps a sentence without words and a word outside the sentences', () => {
        const pieces = punctuatedWords({
            segments: [
                {
                    start: 0,
                    end: 2,
                    text: 'Yes.',
                },
                {
                    start: 5,
                    end: 6,
                    text: 'No.',
                },
            ],
            words: [
                {
                    start: 3,
                    end: 4,
                    text: 'maybe',
                },
                {
                    start: 5,
                    end: 6,
                    text: 'No',
                },
            ],
        });

        const texts = pieces.map(({ text }) => text);

        expect(texts).toEqual([
            'Yes.',
            'maybe',
            'No.',
        ]);
    });

    it('uses the sentences when there are no words', () => {
        const segments = [
            {
                start: 0,
                end: 2,
                text: 'Only sentences.',
            },
        ];

        const pieces = punctuatedWords({
            segments,
            words: [],
        });

        expect(pieces).toEqual(segments);
    });
});
