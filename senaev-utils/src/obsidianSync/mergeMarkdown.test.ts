import {
    describe, expect, it,
} from 'vitest';

import { mergeMarkdown } from './mergeMarkdown';

function lines(...items: string[]): string {
    return items.join('\n');
}

/** The same numbers on every run. */
function createRandomInteger(seed: number): (max: number) => number {
    let state = seed;

    return (max) => {
        state = ((state * 1_103_515_245) + 12_345) % 2_147_483_648;

        return Math.floor(state / 65_536) % max;
    };
}

/** Changes, adds and deletes a few lines. Every change has the next word that is nowhere else. */
function editRandomly({
    text, getRandomInteger, createWord,
}: {
    text: string;
    getRandomInteger: (max: number) => number;
    createWord: () => string;
}): string {
    const result = text.split('\n');

    for (let edit = 0; edit < 3; edit += 1) {
        const index = getRandomInteger(result.length);
        const words = (result[index] ?? '').split(' ');

        switch (getRandomInteger(4)) {
        case 0:
            result.splice(index, 0, `- ${createWord()}`);
            break;
        case 1:
            words[getRandomInteger(words.length)] = createWord();
            result[index] = words.join(' ');
            break;
        case 2:
            result[index] += ` ${createWord()}`;
            break;
        default:
            result.splice(index, 1, ...(result.length === 1 ? [createWord()] : []));
        }
    }

    return result.join('\n');
}

describe('mergeMarkdown', () => {
    it.each([
        {
            name: 'B1: keeps the edits of different lines',
            base: lines('milk', 'bread', 'tea'),
            local: lines('milk 2 l', 'bread', 'tea'),
            server: lines('milk', 'bread', 'tea', 'eggs'),
            expected: lines('milk 2 l', 'bread', 'tea', 'eggs'),
            linesKeptTwice: 0,
        },
        {
            name: 'B2: joins the edits of different words of a line',
            base: '- [ ] Meet on Monday at 10',
            local: '- [x] Meet on Tuesday at 10',
            server: '- [ ] Meet on Monday at 12',
            expected: '- [x] Meet on Tuesday at 12',
            linesKeptTwice: 0,
        },
        {
            name: 'B2a: keeps both lines when the same word changed',
            base: lines('# Plan', 'Meet on Monday', 'End'),
            local: lines('# Plan', 'Meet on Tuesday', 'End'),
            server: lines('# Plan', 'Meet on Friday', 'End'),
            expected: lines('# Plan', 'Meet on Friday', 'Meet on Tuesday', 'End'),
            linesKeptTwice: 1,
        },
        {
            name: 'B2a: keeps both versions when lines were also added there',
            base: lines('# Plan', 'call the bank', 'End'),
            local: lines('# Plan', 'call the bank today', 'buy milk', 'End'),
            server: lines('# Plan', 'call the bank about the card', 'End'),
            expected: lines('# Plan', 'call the bank about the card', 'call the bank today', 'buy milk', 'End'),
            linesKeptTwice: 1,
        },
        {
            name: 'B2b: keeps a line that is changed here and deleted there',
            base: lines('A', 'old text', 'B'),
            local: lines('A', 'old text, new idea', 'B'),
            server: lines('A', 'B'),
            expected: lines('A', 'old text, new idea', 'B'),
            linesKeptTwice: 0,
        },
        {
            name: 'B2b: keeps a line that is deleted here and changed there',
            base: lines('A', 'old text', 'B'),
            local: lines('A', 'B'),
            server: lines('A', 'old text, new idea', 'B'),
            expected: lines('A', 'old text, new idea', 'B'),
            linesKeptTwice: 0,
        },
        {
            name: 'deletes a line that only one side deleted',
            base: lines('A', 'old text', 'B', 'C', 'D'),
            local: lines('A', 'B', 'C', 'D'),
            server: lines('A', 'old text', 'B', 'C', 'D2'),
            expected: lines('A', 'B', 'C', 'D2'),
            linesKeptTwice: 0,
        },
        {
            name: 'has the same edit of both sides once',
            base: lines('A', 'B'),
            local: lines('A', 'new', 'B'),
            server: lines('A', 'new', 'B'),
            expected: lines('A', 'new', 'B'),
            linesKeptTwice: 0,
        },
        {
            name: 'B3: takes the server text when the local one is empty',
            base: 'base',
            local: '',
            server: 'server',
            expected: 'server',
            linesKeptTwice: 0,
        },
        {
            name: 'B3: keeps the local text when the server one is empty',
            base: 'base',
            local: 'local',
            server: '',
            expected: 'local',
            linesKeptTwice: 0,
        },
        {
            name: 'B4: without a last synced text, has equal lines once and all different ones',
            base: '',
            local: lines('# Day', 'from phone', '## Notes', ''),
            server: lines('# Day', 'from Mac', '## Notes', ''),
            expected: lines('# Day', 'from Mac', 'from phone', '## Notes', ''),
            linesKeptTwice: 1,
        },
        {
            name: 'B5: keeps a filled daily note when the other side has a fresh one',
            base: '',
            local: lines('# Day', '- [ ] run', '- [ ] read', '## Notes', ''),
            server: lines('# Day', '- [x] run', '- [ ] read', '## Notes', 'Good day', ''),
            expected: lines('# Day', '- [x] run', '- [ ] run', '- [ ] read', '## Notes', 'Good day', ''),
            linesKeptTwice: 1,
        },
        {
            name: 'B16: keeps the lines that both sides added in the same place, and none of them is there twice',
            base: lines('# Day', '- run'),
            local: lines('# Day', '- run', '- from phone'),
            server: lines('# Day', '- run', '- from Mac'),
            expected: lines('# Day', '- run', '- from Mac', '- from phone'),
            linesKeptTwice: 0,
        },
    ])('$name', ({
        base, local, server, expected, linesKeptTwice,
    }) => {
        const result = mergeMarkdown({
            baseText: base,
            localText: local,
            serverText: server,
        });

        expect(result).toEqual({
            text: expected,
            linesKeptTwice,
        });
    });

    it('B2c: loses no added or changed word in random merges', () => {
        const getRandomInteger = createRandomInteger(1);
        const baseText = lines('# Plan', '- call the bank', '- buy milk and bread', '', 'Some text here', 'The end');
        let lastWord = 0;
        const lostWords: string[] = [];

        for (let round = 0; round < 500; round += 1) {
            const firstWord = lastWord;
            const createWord = () => {
                lastWord += 1;

                return `new${lastWord}`;
            };
            const localText = editRandomly({
                text: baseText,
                getRandomInteger,
                createWord,
            });
            const serverText = editRandomly({
                text: baseText,
                getRandomInteger,
                createWord,
            });
            const { text: mergedText } = mergeMarkdown({
                baseText,
                localText,
                serverText,
            });
            const mergedWords = new Set(mergedText.split(/\s+/));

            // A later edit can delete the word of an earlier one, so only the words that are still there count.
            const newWords = `${localText}\n${serverText}`.split(/\s+/)
                .filter((word) => word.startsWith('new'));

            expect(lastWord).toBeGreaterThan(firstWord);
            const lostNewWords = newWords.filter((word) => !mergedWords.has(word));

            lostWords.push(...lostNewWords);
        }

        expect(lostWords).toEqual([]);
    });
});
