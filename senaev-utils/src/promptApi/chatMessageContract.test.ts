import {
    describe, expect, it,
} from 'vitest';

import { isClaudeChatId } from './chatMessageContract';

describe('isClaudeChatId', () => {
    it('accepts only the ID of a chat', () => {
        const accepted = [
            'session_01ABCdef',
            'session_',
            'Fix the bug',
            '--settings',
            'session_01ABCdef --settings',
            'session_01ABCdef\n',
        ].filter(isClaudeChatId);

        expect(accepted).toEqual(['session_01ABCdef']);
    });
});
