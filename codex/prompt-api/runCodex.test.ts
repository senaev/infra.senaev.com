import { existsSync, readFileSync } from 'node:fs';

import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import type { PromptApiRequest } from 'senaev-utils/src/promptApi/promptApiContract';

import {
    CodexSpawner, createPromptRunner, parseCodexEvents,
} from './runCodex';

const X_REQUEST: PromptApiRequest = {
    prompt: 'x',
    jsonSchema: undefined,
    sessionId: undefined,
    model: undefined,
    reasoningEffort: undefined,
    toolsEnabled: true,
};
const WEATHER_REQUEST: PromptApiRequest = {
    ...X_REQUEST,
    prompt: 'Weather in Madrid?',
};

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
        cwd: undefined as string | undefined,
        stdin: '',
        killed: false,
        close: (_stdout: string, _stderr: string, _exitCode: number | null) => {},
        fail: (_error: Error) => {},
    };
    const spawn: CodexSpawner = (args, cwd) => {
        fake.args = args;
        fake.cwd = cwd;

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
    const { signal } = new AbortController();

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
        })(WEATHER_REQUEST, signal);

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
        expect(fake.cwd).toBeUndefined();
        expect(fake.stdin).toBe('Weather in Madrid?');
    });

    it('adds the prompt to an existing session, in the folder of the sessions', async () => {
        const { fake, spawn } = createFakeCodex();
        const run = createPromptRunner({
            spawnCodex: spawn,
            timeoutMs: 1000,
        })({
            ...X_REQUEST,
            prompt: 'PR #1 was merged',
            sessionId: '019b2f6e-5c4d-7a10-9e3b-2f1c0d8a6b42',
        }, signal);

        fake.close(SUCCESS, '', 0);

        await expect(run).resolves.toMatchObject({ isError: false });
        expect(fake.args).toEqual([
            'exec',
            'resume',
            '--json',
            '--skip-git-repo-check',
            '--dangerously-bypass-approvals-and-sandbox',
            '019b2f6e-5c4d-7a10-9e3b-2f1c0d8a6b42',
            '-',
        ]);
        expect(fake.cwd).toBe('/code');
        expect(fake.stdin).toBe('PR #1 was merged');
    });

    it('passes the JSON Schema of the answer in a file that lives while the run goes on', async () => {
        const { fake, spawn } = createFakeCodex();
        const run = createPromptRunner({
            spawnCodex: spawn,
            timeoutMs: 1000,
        })({
            ...X_REQUEST,
            jsonSchema: { type: 'object' },
        }, signal);
        const [
            flag,
            schemaFileArg,
            stdinArg,
        ] = fake.args.slice(-3);
        const schemaFile = schemaFileArg ?? '';
        const schema = readFileSync(schemaFile, 'utf8');

        expect(flag).toBe('--output-schema');
        expect(stdinArg).toBe('-');
        expect(schema).toBe('{"type":"object"}');

        fake.close(SUCCESS, '', 0);

        await expect(run).resolves.toMatchObject({ isError: false });
        const schemaFileExists = existsSync(schemaFile);

        expect(schemaFileExists).toBe(false);
    });

    it('runs the model and effort of the request in the read-only sandbox without tools', async () => {
        const { fake, spawn } = createFakeCodex();
        const run = createPromptRunner({
            spawnCodex: spawn,
            timeoutMs: 1000,
        })({
            ...X_REQUEST,
            model: 'gpt-6-luna',
            reasoningEffort: 'low',
            toolsEnabled: false,
        }, signal);

        fake.close(SUCCESS, '', 0);

        await expect(run).resolves.toMatchObject({ isError: false });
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
    });

    it('reports the end of stderr when the run fails without events', async () => {
        const { fake, spawn } = createFakeCodex();
        const run = createPromptRunner({
            spawnCodex: spawn,
            timeoutMs: 1000,
        })(X_REQUEST, signal);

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
        })(X_REQUEST, signal);

        fake.close(SUCCESS, 'warning: something\n', 0);
        await expect(answered).resolves.toMatchObject({ result: '## Report' });

        const failed = createPromptRunner({
            spawnCodex: spawn,
            timeoutMs: 1000,
        })(X_REQUEST, signal);

        fake.close(FAILURE, 'warning: something\n', 1);
        await expect(failed).resolves.toMatchObject({ result: '401 Unauthorized' });
    });

    it('stops a run that takes too long', async () => {
        const { fake, spawn } = createFakeCodex();
        const run = createPromptRunner({
            spawnCodex: spawn,
            timeoutMs: 1000,
        })(X_REQUEST, signal);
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

        await expect(run).rejects.toThrow('codex exec did not finish in 1000 ms');
    });

    it('stops the run when the caller cancels it, once the process has closed', async () => {
        const { fake, spawn } = createFakeCodex();
        const controller = new AbortController();
        const run = createPromptRunner({
            spawnCodex: spawn,
            timeoutMs: 1000,
        })(X_REQUEST, controller.signal);

        controller.abort();
        expect(fake.killed).toBe(true);
        fake.close('', '', null);

        await expect(run).rejects.toThrow('The caller cancelled the run');
    });

    it('does not start a run that the caller has already cancelled', async () => {
        const { fake, spawn } = createFakeCodex();
        const controller = new AbortController();

        controller.abort();
        const run = createPromptRunner({
            spawnCodex: spawn,
            timeoutMs: 1000,
        })(X_REQUEST, controller.signal);

        await expect(run).rejects.toThrow('The caller cancelled the run');
        expect(fake.args).toEqual([]);
    });

    it('fails when the CLI cannot start', async () => {
        const { fake, spawn } = createFakeCodex();
        const run = createPromptRunner({
            spawnCodex: spawn,
            timeoutMs: 1000,
        })(X_REQUEST, signal);

        fake.fail(new Error('spawn codex ENOENT'));

        await expect(run).rejects.toThrow('ENOENT');
    });
});
