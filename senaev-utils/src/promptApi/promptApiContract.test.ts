import {
    describe, expect, it,
} from 'vitest';

import { MAX_PROMPT_LENGTH, parseResumeSessionArgs } from './promptApiContract';

const SESSION_ID = '98c99010-0d60-436d-b52a-4b126a0b7fd3';

describe('parseResumeSessionArgs', () => {
    it('reads the session and the message', () => {
        const request = parseResumeSessionArgs([
            SESSION_ID,
            'PR #1 was merged',
        ]);

        expect(request).toEqual({
            prompt: 'PR #1 was merged',
            jsonSchema: undefined,
            sessionId: SESSION_ID,
        });
    });

    it.each([
        [
            'an option of the CLI as the session',
            [
                '--dangerously-skip-permissions',
                'x',
            ],
        ],
        [
            'a thread name as the session',
            [
                'my-thread-name',
                'x',
            ],
        ],
        [
            'an empty message',
            [
                SESSION_ID,
                '  ',
            ],
        ],
        [
            'a too long message',
            [
                SESSION_ID,
                'x'.repeat(MAX_PROMPT_LENGTH + 1),
            ],
        ],
        [
            'no message',
            [SESSION_ID],
        ],
        [
            'an extra argument',
            [
                SESSION_ID,
                'a',
                'b',
            ],
        ],
    ])('rejects %s', (_case, args) => {
        const request = parseResumeSessionArgs(args);

        expect(request).toBeUndefined();
    });
});
