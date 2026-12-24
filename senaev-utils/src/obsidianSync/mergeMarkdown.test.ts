import {
    describe, expect, it,
} from 'vitest';

import { MILLISECONDS_IN_MINUTE } from '../types/Time/const';

import { mergeMarkdown } from './mergeMarkdown';

const NOW = Date.parse('2026-12-24T12:00:00Z');
const HOUR_AGO = NOW - (60 * MILLISECONDS_IN_MINUTE);

/** Merges two changes of a note that was synced before. */
function merge({
    base, local, server,
}: {
    base: string;
    local: string;
    server: string;
}) {
    return mergeMarkdown({
        baseText: base,
        local: {
            text: local,
            createdAt: HOUR_AGO,
            modifiedAt: NOW,
        },
        server: {
            text: server,
            modifiedAt: NOW,
        },
        now: NOW,
    });
}

function lines(...items: string[]): string {
    return items.join('\n');
}

describe('mergeMarkdown', () => {
    it('keeps the edits of different lines by both sides', () => {
        const result = merge({
            base: lines('# Plan', 'First thing', 'Some text between them', 'Second thing', 'The end'),
            local: lines('# Plan', 'First thing, done at home', 'Some text between them', 'Second thing', 'The end, at last'),
            server: lines('# Plan', 'First thing', 'Some text between them', 'Second thing, from the phone', 'The end'),
        });

        expect(result).toEqual({
            result: 'merged',
            text: lines('# Plan', 'First thing, done at home', 'Some text between them', 'Second thing, from the phone', 'The end, at last'),
            droppedPieces: 0,
        });
    });

    it('keeps a server edit between many local edits', () => {
        const base = Array.from({ length: 20 }, (_, index) => `Line ${index} has some words about topic ${index * 7}.`);
        const withEdits = (edits: Record<number, string>) => base.map((line, index) => edits[index] ?? line).join('\n');
        const localEdits = {
            2: 'local two',
            7: 'local seven',
            13: 'local thirteen',
            18: 'local eighteen',
        };
        const serverEdits = { 10: 'server ten' };
        const result = merge({
            base: withEdits({}),
            local: withEdits(localEdits),
            server: withEdits(serverEdits),
        });

        expect(result).toEqual({
            result: 'merged',
            text: withEdits({
                ...localEdits,
                ...serverEdits,
            }),
            droppedPieces: 0,
        });
    });

    it('drops and counts a piece whose place is gone', () => {
        const server = lines('Intro paragraph.', '', 'Last paragraph.');
        const result = merge({
            base: lines('Intro paragraph.', 'Buy milk and bread tomorrow.', 'Last paragraph.'),
            local: lines('Intro paragraph.', 'Buy milk, eggs and bread tomorrow.', 'Last paragraph.'),
            server,
        });

        expect(result).toEqual({
            result: 'merged',
            text: server,
            droppedPieces: 1,
        });
    });

    it('can put a piece on a similar line without counting it, as Obsidian Sync does', () => {
        const result = merge({
            base: lines('- [ ] Call the bank about the card', '- [ ] Call the bank about the loan', '- [ ] Buy milk', ''),
            local: lines('- [ ] Call the bank about the card', '- [x] Call the bank about the loan', '- [ ] Buy milk', ''),
            server: lines('- [ ] Call the bank about the card', '- [ ] Buy milk', ''),
        });

        expect(result).toEqual({
            result: 'merged',
            text: lines('- [ ] Call the bank about the card', '- [x] Buy milk', ''),
            droppedPieces: 0,
        });
    });

    it.each([
        {
            name: 'takes the server text when the local one is empty',
            local: '',
            server: 'server',
            expected: 'take_server_version',
        },
        {
            name: 'keeps the local text when the server one is empty',
            local: 'local',
            server: '',
            expected: 'keep_local_version',
        },
        {
            name: 'keeps the local text when the server one has not changed',
            local: 'local',
            server: 'base',
            expected: 'keep_local_version',
        },
        {
            name: 'keeps the local text when both are equal',
            local: 'same',
            server: 'same',
            expected: 'keep_local_version',
        },
    ])('$name', ({
        local, server, expected,
    }) => {
        const result = merge({
            base: 'base',
            local,
            server,
        });

        expect(result).toEqual({ result: expected });
    });

    it.each([
        {
            name: 'takes the server version when the local note is under 3 minutes old',
            createdAt: NOW - (2 * MILLISECONDS_IN_MINUTE),
            serverModifiedAt: HOUR_AGO,
            expected: 'take_server_version',
        },
        {
            name: 'takes a newer server version',
            createdAt: HOUR_AGO,
            serverModifiedAt: NOW + 1,
            expected: 'take_server_version',
        },
        {
            name: 'keeps a newer local version',
            createdAt: HOUR_AGO,
            serverModifiedAt: NOW - 1,
            expected: 'keep_local_version',
        },
    ])('without a common version, $name', ({
        createdAt, serverModifiedAt, expected,
    }) => {
        const result = mergeMarkdown({
            baseText: '',
            local: {
                text: 'local',
                createdAt,
                modifiedAt: NOW,
            },
            server: {
                text: 'server',
                modifiedAt: serverModifiedAt,
            },
            now: NOW,
        });

        expect(result).toEqual({ result: expected });
    });
});
