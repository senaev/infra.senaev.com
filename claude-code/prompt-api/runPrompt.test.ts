import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import {
    ClaudeSpawner, createPromptRunner, parsePromptResult, type PromptRequest,
} from './runPrompt';

describe('parsePromptResult', () => {
    it('reads the answer and the run details', () => {
        const parsedPromptResult = parsePromptResult('{"type":"result","subtype":"success","is_error":false,"duration_ms":5100,"num_turns":3,"result":"☀️ Sunny","total_cost_usd":0.04}');

        expect(parsedPromptResult).toEqual({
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

function createFakeClaude() {
    const fake = {
        args: [] as string[],
        stdin: '',
        killed: false,
        /** Ends the cleanup of the process group that kill() started. */
        finishStopping: () => {},
        close: (_stdout: string, _stderr: string) => {},
        fail: (_error: Error) => {},
    };
    const spawn: ClaudeSpawner = (args) => {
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

function promptRequest(prompt: string, overrides: Partial<PromptRequest> = {}): PromptRequest {
    return {
        prompt,
        model: undefined,
        timeoutMs: undefined,
        withoutTools: false,
        ...overrides,
    };
}

const X_REQUEST = promptRequest('x');
const WEATHER_REQUEST = promptRequest('Weather in Madrid?');
const HAIKU_REQUEST = promptRequest('x', {
    model: 'haiku',
    timeoutMs: 1000,
    withoutTools: true,
});

describe('createPromptRunner', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('runs claude -p without approvals and passes the prompt through stdin', async () => {
        const { fake, spawn } = createFakeClaude();
        const run = createPromptRunner({
            spawnClaude: spawn,
            model: 'sonnet',
            timeoutMs: 1000,
        })(WEATHER_REQUEST);

        fake.close('{"is_error":false,"result":"🌧️ Rain"}', '');

        await expect(run).resolves.toMatchObject({ result: '🌧️ Rain' });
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

    it('uses the model, the time limit and the tool restriction of the request', async () => {
        const { fake, spawn } = createFakeClaude();
        const run = createPromptRunner({
            spawnClaude: spawn,
            model: 'sonnet',
            timeoutMs: 10_000,
        })(HAIKU_REQUEST);
        const assertion = expect(run).rejects.toThrow('did not finish in 1000 ms');

        expect(fake.args).toEqual([
            '--print',
            '--output-format',
            'json',
            '--permission-mode',
            'dontAsk',
            '--tools',
            '',
            '--strict-mcp-config',
            '--model',
            'haiku',
        ]);
        await vi.advanceTimersByTimeAsync(1000);
        fake.close('', '');
        fake.finishStopping();

        await assertion;
        expect(fake.killed).toBe(true);
    });

    it('reports the end of stderr when there is no result', async () => {
        const { fake, spawn } = createFakeClaude();
        const run = createPromptRunner({
            spawnClaude: spawn,
            model: 'sonnet',
            timeoutMs: 1000,
        })(X_REQUEST);

        fake.close('', 'Invalid API key · Please run /login\n');

        await expect(run).rejects.toThrow('claude -p printed no result: Invalid API key · Please run /login');
    });

    it('stops a run that takes too long and fails only once the process has closed', async () => {
        const { fake, spawn } = createFakeClaude();
        let settled = false;
        const run = createPromptRunner({
            spawnClaude: spawn,
            model: 'sonnet',
            timeoutMs: 1000,
        })(X_REQUEST).finally(() => {
            settled = true;
        });
        const assertion = expect(run).rejects.toThrow('did not finish in 1000 ms');

        await vi.advanceTimersByTimeAsync(1000);
        // Killed, but still running: the request holds the lock of the server until the close.
        expect(fake.killed).toBe(true);
        expect(settled).toBe(false);

        fake.close('{"is_error":false,"result":"late"}', '');
        await vi.advanceTimersByTimeAsync(0);
        // Closed, but the group gets its SIGKILL only after the grace time: the run still goes on.
        expect(settled).toBe(false);
        fake.finishStopping();

        await assertion;
    });

    it('fails when the CLI cannot start', async () => {
        const { fake, spawn } = createFakeClaude();
        const run = createPromptRunner({
            spawnClaude: spawn,
            model: 'sonnet',
            timeoutMs: 1000,
        })(X_REQUEST);

        fake.fail(new Error('spawn claude ENOENT'));

        await expect(run).rejects.toThrow('ENOENT');
    });
});
