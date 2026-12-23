import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createFakeClaude } from './createFakeClaude.test-util';
import { createChatMessageSender } from './sendChatMessage';

const MESSAGE = {
    chatId: 'session_01ABCdef',
    text: 'PR #1 was merged',
};

function startSending() {
    const { fake, spawn } = createFakeClaude();
    const sending = createChatMessageSender({
        spawnClaude: spawn,
        timeoutMs: 1000,
    })(MESSAGE);

    return {
        fake,
        sending,
    };
}

describe('createChatMessageSender', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('passes the text through stdin to the chat', async () => {
        const { fake, sending } = startSending();

        fake.close('{"ok":true,"session_id":"session_01ABCdef"}', '');

        await expect(sending).resolves.toBeUndefined();
        expect(fake.args).toEqual([
            '--print',
            '--output-format',
            'json',
            '--cloud',
            'session_01ABCdef',
        ]);
        expect(fake.stdin).toBe('PR #1 was merged');
    });

    it.each([
        [
            'the error of the result',
            '{"ok":false,"error":"session is archived"}',
            '',
            'session is archived',
        ],
        [
            'the error in stderr',
            '',
            'Not logged in\n',
            'Not logged in',
        ],
        [
            'an unknown result',
            '{}',
            '',
            'unexpected output',
        ],
    ])('fails with %s', async (_name, stdout, stderr, message) => {
        const { fake, sending } = startSending();

        fake.close(stdout, stderr);

        await expect(sending).rejects.toThrow(message);
    });

    it('stops a send that takes too long', async () => {
        const { fake, sending } = startSending();
        const failure = expect(sending).rejects.toThrow('did not finish in 1000 ms');

        await vi.advanceTimersByTimeAsync(1000);

        await failure;
        expect(fake.killed).toBe(true);
    });
});
