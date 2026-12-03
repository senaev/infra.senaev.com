import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import {
    CodexSpawner, createPromptRunner, parseCodexEvents, type PromptRequest,
} from './runCodex';

function promptRequest(prompt: string, overrides: Partial<PromptRequest> = {}): PromptRequest {
    return {
        prompt,
        model: undefined,
        reasoningEffort: undefined,
        timeoutMs: undefined,
        withoutTools: false,
        ...overrides,
    };
}

const X_REQUEST = promptRequest('x');
const WEATHER_REQUEST = promptRequest('Weather in Madrid?');
const LUNA_REQUEST = promptRequest('x', {
    model: 'gpt-6-luna',
    reasoningEffort: 'low',
    timeoutMs: 1000,
    withoutTools: true,
});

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
        /** Ends the cleanup of the process group that kill() started. */
        finishStopping: () => {},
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

                return new Promise<void>((resolve) => {
                    fake.finishStopping = resolve;
                });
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
        })(WEATHER_REQUEST);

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

    it('uses the model, the reasoning effort, the time limit and the read-only sandbox of the request', async () => {
        const { fake, spawn } = createFakeCodex();
        const run = createPromptRunner({
            spawnCodex: spawn,
            timeoutMs: 10_000,
        })(LUNA_REQUEST);
        const assertion = expect(run).rejects.toThrow('did not finish in 1000 ms');

        expect(fake.args).toEqual([
            'exec',
            '--json',
            '--skip-git-repo-check',
            '--sandbox',
            'read-only',
            '--config',
            'approval_policy="never"',
            '--config',
            'web_search="disabled"',
            '--config',
            'shell_environment_policy.inherit="none"',
            '--disable',
            'apps',
            '--disable',
            'plugins',
            '--model',
            'gpt-6-luna',
            '--config',
            'model_reasoning_effort="low"',
            '-',
        ]);
        await vi.advanceTimersByTimeAsync(1000);
        expect(fake.killed).toBe(true);
        fake.close('', '', null);
        fake.finishStopping();

        await assertion;
    });

    it('reports the end of stderr when the run fails without events', async () => {
        const { fake, spawn } = createFakeCodex();
        const run = createPromptRunner({
            spawnCodex: spawn,
            timeoutMs: 1000,
        })(X_REQUEST);

        fake.close('', 'Error loading config.toml: unknown variant\n', 1);

        await expect(run).resolves.toMatchObject({
            result: 'Error loading config.toml: unknown variant',
            isError: true,
        });
    });

    it('keeps the answer and the turn failure instead of stderr', async () => {
        const { fake, spawn } = createFakeCodex();
        const answered = createPromptRunner({
            spawnCodex: spawn,
            timeoutMs: 1000,
        })(X_REQUEST);

        fake.close(SUCCESS, 'warning: something\n', 0);
        await expect(answered).resolves.toMatchObject({ result: '## Report' });

        const failed = createPromptRunner({
            spawnCodex: spawn,
            timeoutMs: 1000,
        })(X_REQUEST);

        fake.close(FAILURE, 'warning: something\n', 1);
        await expect(failed).resolves.toMatchObject({ result: '401 Unauthorized' });
    });

    it('stops a run that takes too long', async () => {
        const { fake, spawn } = createFakeCodex();
        const run = createPromptRunner({
            spawnCodex: spawn,
            timeoutMs: 1000,
        })(X_REQUEST);
        let settled = false;

        run.then(() => {
            settled = true;
        }, () => {
            settled = true;
        });
        await vi.advanceTimersByTimeAsync(1000);

        // The run is stopped, and the request waits until the process has closed, also when the
        // kill fails.
        fake.fail(new Error('kill EPERM'));
        await vi.advanceTimersByTimeAsync(0);
        expect(fake.killed).toBe(true);
        expect(settled).toBe(false);

        fake.close(SUCCESS, '', null);
        await vi.advanceTimersByTimeAsync(0);
        // Closed, but the group gets its SIGKILL only after the grace time: the run still goes on.
        expect(settled).toBe(false);
        fake.finishStopping();

        await expect(run).rejects.toThrow('codex exec did not finish in 1000 ms');
    });

    it('fails when the CLI cannot start', async () => {
        const { fake, spawn } = createFakeCodex();
        const run = createPromptRunner({
            spawnCodex: spawn,
            timeoutMs: 1000,
        })(X_REQUEST);

        fake.fail(new Error('spawn codex ENOENT'));

        await expect(run).rejects.toThrow('ENOENT');
    });
});
