import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import {
    CodexSpawner, createPromptRunner, parseCodexEvents,
} from './runCodex';

// The events of `codex exec --json` 0.170.0, shortened.
const SUCCESS = [
    '{"type":"thread.started","thread_id":"t1"}',
    '{"type":"turn.started"}',
    '{"type":"item.completed","item":{"id":"i0","type":"agent_message","text":"Searching"}}',
    '{"type":"item.completed","item":{"id":"i1","type":"command_execution","command":"ls"}}',
    '{"type":"item.completed","item":{"id":"i2","type":"agent_message","text":"## Report"}}',
    '{"type":"turn.completed","usage":{"input_tokens":10,"output_tokens":5}}',
    '',
].join('\n');
const FAILURE = [
    '{"type":"thread.started","thread_id":"t1"}',
    '{"type":"turn.started"}',
    '{"type":"error","message":"Reconnecting... 1/5"}',
    '{"type":"item.completed","item":{"id":"i0","type":"error","message":"401 Unauthorized"}}',
    '{"type":"turn.failed","error":{"message":"401 Unauthorized"}}',
    '',
].join('\n');

describe('parseCodexEvents', () => {
    it('takes the last agent message as the answer', () => {
        const parsed = parseCodexEvents(SUCCESS, 0, 700);

        expect(parsed).toEqual({
            result: '## Report',
            isError: false,
            durationMs: 700,
            numTurns: 1,
        });
    });

    it('reports a failed turn with its message', () => {
        const parsed = parseCodexEvents(FAILURE, 1, 700);

        expect(parsed).toMatchObject({
            result: '401 Unauthorized',
            isError: true,
        });
    });

    it('is an error when the CLI fails after the answer or prints no answer', () => {
        const failedAfterAnswer = parseCodexEvents(SUCCESS, 1, 0);
        const noAnswer = parseCodexEvents('not json\n', 0, 0);

        expect(failedAfterAnswer.isError).toBe(true);
        expect(noAnswer).toMatchObject({
            result: '',
            isError: true,
        });
    });
});

function createFakeCodex() {
    const fake = {
        args: [] as string[],
        stdin: '',
        killed: false,
        close: (_stdout: string, _stderr: string, _exitCode: number | null) => {},
        fail: (_error: Error) => {},
    };
    const spawn: CodexSpawner = (args) => {
        fake.args = args;

        return {
            writeStdin: (text) => {
                fake.stdin = text;
            },
            onClose: (listener) => {
                fake.close = listener;
            },
            onError: (listener) => {
                fake.fail = listener;
            },
            kill: () => {
                fake.killed = true;
            },
        };
    };

    return {
        fake,
        spawn,
    };
}

describe('createPromptRunner', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('runs codex exec without approvals, with the prompt on stdin', async () => {
        const { fake, spawn } = createFakeCodex();
        const run = createPromptRunner({
            spawnCodex: spawn,
            timeoutMs: 1000,
        })('Weather in Madrid?');

        await vi.advanceTimersByTimeAsync(300);
        fake.close(SUCCESS, '', 0);

        await expect(run).resolves.toEqual({
            result: '## Report',
            isError: false,
            durationMs: 300,
            numTurns: 1,
        });
        expect(fake.args).toEqual([
            'exec',
            '--json',
            '--skip-git-repo-check',
            '--dangerously-bypass-approvals-and-sandbox',
            '-',
        ]);
        expect(fake.stdin).toBe('Weather in Madrid?');
    });

    it('stops a run that takes too long', async () => {
        const { fake, spawn } = createFakeCodex();
        const run = createPromptRunner({
            spawnCodex: spawn,
            timeoutMs: 1000,
        })('x');
        const assertion = expect(run).rejects.toThrow('codex exec did not finish in 1000 ms');

        // The process does not close after the kill: the request fails anyway.
        await vi.advanceTimersByTimeAsync(1000);

        await assertion;
        expect(fake.killed).toBe(true);
        fake.close(SUCCESS, '', 0);
    });

    it('fails when the CLI cannot start', async () => {
        const { fake, spawn } = createFakeCodex();
        const run = createPromptRunner({
            spawnCodex: spawn,
            timeoutMs: 1000,
        })('x');

        fake.fail(new Error('spawn codex ENOENT'));

        await expect(run).rejects.toThrow('ENOENT');
    });
});
