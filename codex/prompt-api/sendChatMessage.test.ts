import {
    describe, expect, it, vi,
} from 'vitest';

import type { CodexSpawner, SpawnedCodex } from './runCodex';
import { createChatMessageSender } from './sendChatMessage';

const CHAT_ID = '00000000-0000-7000-8000-000000000001';
const DAEMON_SOCKET = '/test/app-server-control.sock';
const TIMEOUT_MS = 100;

function createSender(onClose: SpawnedCodex['onClose']) {
    const kill = vi.fn();
    const spawnCodex = vi.fn<CodexSpawner>().mockReturnValue({
        onClose,
        kill,
        onError: vi.fn(),
        writeStdin: vi.fn(),
    });
    const send = createChatMessageSender({
        spawnCodex,
        timeoutMs: TIMEOUT_MS,
        daemonSocket: DAEMON_SOCKET,
    });

    return {
        send,
        spawnCodex,
        kill,
    };
}

describe('createChatMessageSender', () => {
    it('queues the text as one argument and resumes the thread on the managed daemon', async () => {
        const { send, spawnCodex } = createSender((listener) => listener('', '', 0));
        const text = '--example\nsecond line';

        await send({
            chatId: CHAT_ID,
            text,
        });

        expect(spawnCodex).toHaveBeenCalledExactlyOnceWith([
            'queue',
            '--remote',
            `unix://${DAEMON_SOCKET}`,
            '--thread',
            CHAT_ID,
            `--message=${text}`,
            '--resume',
        ], undefined);
    });

    it('reports a queue failure without including CLI output', async () => {
        const { send } = createSender((listener) => listener('', 'the message that failed', 1));
        const result = send({
            chatId: CHAT_ID,
            text: 'the message that failed',
        });

        await expect(result).rejects.toThrow('codex queue failed (exit code 1)');
    });

    it('stops a queue command that times out', async () => {
        vi.useFakeTimers();

        try {
            const onClose = vi.fn();
            const { send, kill } = createSender(onClose);
            const result = send({
                chatId: CHAT_ID,
                text: 'Checks passed',
            });
            const assertion = expect(result).rejects.toThrow('codex queue did not finish in 100 ms');

            await vi.advanceTimersByTimeAsync(TIMEOUT_MS);
            await assertion;

            expect(kill).toHaveBeenCalledOnce();
        } finally {
            vi.useRealTimers();
        }
    });
});
