import {
    describe, expect, it,
} from 'vitest';

import { formatDialogue, groupTurns } from './buildDialogue';

describe('groupTurns', () => {
    it('joins the consecutive words of a voice into one turn', () => {
        const turns = groupTurns([
            {
                start: 1,
                end: 2,
                text: 'How',
                speaker: 1,
            },
            {
                start: 2,
                end: 3,
                text: 'are you?',
                speaker: 1,
            },
            {
                start: 13,
                end: 14,
                text: 'Fine.',
                speaker: 2,
            },
        ]);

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
