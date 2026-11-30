import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import {
    createClaudeRunner,
    createCodexRunner,
    createPromptRunner,
    EngineRunner,
    isClaudeLimitReached,
    parseCodexEvents,
    parsePromptResult,
    ProcessSpawner,
    PromptResult,
} from './runPrompt';

describe('parsePromptResult', () => {
    it('reads the answer and the run details', () => {
        const parsedPromptResult = parsePromptResult('{"type":"result","subtype":"success","is_error":false,"duration_ms":5100,"num_turns":3,"result":"☀️ Sunny","total_cost_usd":0.04}');

        expect(parsedPromptResult).toEqual({
            engine: 'claude',
            result: '☀️ Sunny',
            isError: false,
            durationMs: 5100,
            numTurns: 3,
            costUsd: 0.04,
        });
    });

    it('accepts a failed run without a result', () => {
        const parsedPromptResult = parsePromptResult('{"subtype":"error_max_turns","is_error":true}');

        expect(parsedPromptResult).toEqual({
            engine: 'claude',
            result: '',
            isError: true,
            durationMs: 0,
            numTurns: 0,
            costUsd: null,
        });
    });

    it('rejects output that is not a result', () => {
        expect(() => parsePromptResult('Error: not logged in')).toThrow();
        expect(() => parsePromptResult('{"result":"x"}')).toThrow('is_error');
    });
});

// The events of `codex exec --json` 0.170.0, shortened.
const CODEX_SUCCESS = [
    '{"type":"thread.started","thread_id":"t1"}',
    '{"type":"turn.started"}',
    '{"type":"item.completed","item":{"id":"i0","type":"agent_message","text":"Searching"}}',
    '{"type":"item.completed","item":{"id":"i1","type":"command_execution","command":"ls"}}',
    '{"type":"item.completed","item":{"id":"i2","type":"agent_message","text":"## Report"}}',
    '{"type":"turn.completed","usage":{"input_tokens":10,"output_tokens":5}}',
    '',
].join('\n');
const CODEX_FAILURE = [
    '{"type":"thread.started","thread_id":"t1"}',
    '{"type":"turn.started"}',
    '{"type":"error","message":"Reconnecting... 1/5"}',
    '{"type":"item.completed","item":{"id":"i0","type":"error","message":"401 Unauthorized"}}',
    '{"type":"turn.failed","error":{"message":"401 Unauthorized"}}',
    '',
].join('\n');

describe('parseCodexEvents', () => {
    it('takes the last agent message as the answer', () => {
        const parsed = parseCodexEvents(CODEX_SUCCESS, 0, 700);

        expect(parsed).toEqual({
            engine: 'codex',
            result: '## Report',
            isError: false,
            durationMs: 700,
            numTurns: 1,
            costUsd: null,
        });
    });

    it('reports a failed turn with its message', () => {
        const parsed = parseCodexEvents(CODEX_FAILURE, 1, 700);

        expect(parsed).toMatchObject({
            result: '401 Unauthorized',
            isError: true,
        });
    });

    it('is an error when the CLI fails after the answer or prints no answer', () => {
        const failedAfterAnswer = parseCodexEvents(CODEX_SUCCESS, 1, 0);
        const noAnswer = parseCodexEvents('not json\n', 0, 0);

        expect(failedAfterAnswer.isError).toBe(true);
        expect(noAnswer).toMatchObject({
            result: '',
            isError: true,
        });
    });
});

function claudeResult(result: string, isError: boolean): PromptResult {
    return {
        engine: 'claude',
        result,
        isError,
        durationMs: 0,
        numTurns: 1,
        costUsd: 0,
    };
}

describe('isClaudeLimitReached', () => {
    it('finds the limit messages of Claude Code', () => {
        const weekly = claudeResult('You\'ve hit your weekly limit · resets 5pm (UTC)', true);
        const usage = claudeResult('Claude AI usage limit reached|1764522000', true);

        const weeklyReached = isClaudeLimitReached(weekly);

        expect(weeklyReached).toBe(true);
        const usageReached = isClaudeLimitReached(usage);

        expect(usageReached).toBe(true);
    });

    it('ignores other errors and answers that only mention a limit', () => {
        const maxTurns = claudeResult('Reached max turns', true);
        const answer = claudeResult('You\'ve hit your weekly limit', false);

        const maxTurnsReached = isClaudeLimitReached(maxTurns);

        expect(maxTurnsReached).toBe(false);
        const answerReached = isClaudeLimitReached(answer);

        expect(answerReached).toBe(false);
    });
});

function createFakeProcess() {
    const fake = {
        args: [] as string[],
        stdin: '',
        killed: false,
        close: (_stdout: string, _stderr: string, _exitCode: number | null) => {},
        fail: (_error: Error) => {},
    };
    const spawn: ProcessSpawner = (args) => {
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

describe('createClaudeRunner', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('runs claude -p without approvals and passes the prompt through stdin', async () => {
        const { fake, spawn } = createFakeProcess();
        const run = createClaudeRunner({
            spawnClaude: spawn,
            model: 'sonnet',
        })('Weather in Madrid?', 1000);

        fake.close('{"is_error":false,"result":"🌧️ Rain"}', '', 0);

        await expect(run).resolves.toMatchObject({
            engine: 'claude',
            result: '🌧️ Rain',
        });
        expect(fake.args).toEqual([
            '--print',
            '--output-format',
            'json',
            '--permission-mode',
            'bypassPermissions',
            '--model',
            'sonnet',
        ]);
        expect(fake.stdin).toBe('Weather in Madrid?');
    });

    it('reports the end of stderr when there is no result', async () => {
        const { fake, spawn } = createFakeProcess();
        const run = createClaudeRunner({
            spawnClaude: spawn,
            model: 'sonnet',
        })('x', 1000);

        fake.close('', 'Invalid API key · Please run /login\n', 1);

        await expect(run).rejects.toThrow('claude -p printed no result: Invalid API key · Please run /login');
    });

    it('stops a run that takes too long', async () => {
        const { fake, spawn } = createFakeProcess();
        const run = createClaudeRunner({
            spawnClaude: spawn,
            model: 'sonnet',
        })('x', 1000);
        const assertion = expect(run).rejects.toThrow('claude -p did not finish in 1000 ms');

        // The process does not close after the kill: the request fails anyway.
        await vi.advanceTimersByTimeAsync(1000);

        await assertion;
        expect(fake.killed).toBe(true);
        fake.close('{"is_error":false,"result":"late"}', '', 0);
    });

    it('fails when the CLI cannot start', async () => {
        const { fake, spawn } = createFakeProcess();
        const run = createClaudeRunner({
            spawnClaude: spawn,
            model: 'sonnet',
        })('x', 1000);

        fake.fail(new Error('spawn claude ENOENT'));

        await expect(run).rejects.toThrow('ENOENT');
    });
});

describe('createCodexRunner', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('runs codex exec without approvals, with the prompt on stdin', async () => {
        const { fake, spawn } = createFakeProcess();
        const run = createCodexRunner(spawn)('Weather in Madrid?', 1000);

        await vi.advanceTimersByTimeAsync(300);
        fake.close(CODEX_SUCCESS, '', 0);

        await expect(run).resolves.toMatchObject({
            engine: 'codex',
            result: '## Report',
            isError: false,
            durationMs: 300,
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
        const { fake, spawn } = createFakeProcess();
        const run = createCodexRunner(spawn)('x', 500);
        const assertion = expect(run).rejects.toThrow('codex exec did not finish in 500 ms');

        await vi.advanceTimersByTimeAsync(500);

        await assertion;
        expect(fake.killed).toBe(true);
    });
});

describe('createPromptRunner', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const LIMIT = claudeResult('You\'ve hit your weekly limit · resets 5pm (UTC)', true);
    const CODEX_ANSWER: PromptResult = {
        ...claudeResult('## Report', false),
        engine: 'codex',
    };

    it('returns the Claude result when Claude answers', async () => {
        const codex = vi.fn<EngineRunner>();
        const answer = claudeResult('## Report', false);
        const run = createPromptRunner({
            claude: () => Promise.resolve(answer),
            codex,
            timeoutMs: 1000,
        });
        const result = run('x');

        await expect(result).resolves.toBe(answer);
        expect(codex).not.toHaveBeenCalled();
    });

    it('runs the prompt with Codex in the time left when the Claude limit is used up', async () => {
        const codex = vi.fn<EngineRunner>(() => Promise.resolve(CODEX_ANSWER));
        const run = createPromptRunner({
            claude: () => {
                vi.advanceTimersByTime(200);

                return Promise.resolve(LIMIT);
            },
            codex,
            timeoutMs: 1000,
        });
        const result = run('Round');

        await expect(result).resolves.toBe(CODEX_ANSWER);
        expect(codex).toHaveBeenCalledWith('Round', 800);
    });

    it('returns the Claude error when Codex is off or the error is another one', async () => {
        const codex = vi.fn<EngineRunner>();
        const other = claudeResult('Reached max turns', true);

        const withoutCodex = createPromptRunner({
            claude: () => Promise.resolve(LIMIT),
            codex: undefined,
            timeoutMs: 1000,
        })('x');
        const otherError = createPromptRunner({
            claude: () => Promise.resolve(other),
            codex,
            timeoutMs: 1000,
        })('x');

        await expect(withoutCodex).resolves.toBe(LIMIT);
        await expect(otherError).resolves.toBe(other);
        expect(codex).not.toHaveBeenCalled();
    });
});
