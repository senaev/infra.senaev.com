import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import type { PromptApiRequest } from 'senaev-utils/src/promptApi/promptApiContract';

import { createFakeClaude } from './createFakeClaude.test-util';
import { createPromptRunner, parsePromptResult } from './runClaude';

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
            costUsd: undefined,
        });
    });

    it('returns the structured output of a run with a JSON Schema as its JSON text', () => {
        const parsedPromptResult = parsePromptResult('{"is_error":false,"result":"Done.","structured_output":{"answer":4}}');

        expect(parsedPromptResult.result).toBe('{"answer":4}');
    });

    it('rejects output that is not a result', () => {
        expect(() => parsePromptResult('Error: not logged in')).toThrow();
        expect(() => parsePromptResult('{"result":"x"}')).toThrow('is_error');
    });
});

describe('createPromptRunner', () => {
    const { signal } = new AbortController();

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
        })(WEATHER_REQUEST, signal);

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
        expect(fake.cwd).toBeUndefined();
        expect(fake.stdin).toBe('Weather in Madrid?');
    });

    it('adds the prompt to an existing session, in the folder of the sessions', async () => {
        const { fake, spawn } = createFakeClaude();
        const run = createPromptRunner({
            spawnClaude: spawn,
            model: 'sonnet',
            timeoutMs: 1000,
        })({
            ...X_REQUEST,
            prompt: 'PR #1 was merged',
            sessionId: '98c99010-0d60-436d-b52a-4b126a0b7fd3',
        }, signal);

        fake.close('{"is_error":false,"result":"Noted."}', '');

        await expect(run).resolves.toMatchObject({ result: 'Noted.' });
        const resumeArgs = fake.args.slice(-2);

        expect(resumeArgs).toEqual([
            '--resume',
            '98c99010-0d60-436d-b52a-4b126a0b7fd3',
        ]);
        expect(fake.cwd).toBe('/code');
        expect(fake.stdin).toBe('PR #1 was merged');
    });

    it('passes the JSON Schema of the answer', async () => {
        const { fake, spawn } = createFakeClaude();
        const run = createPromptRunner({
            spawnClaude: spawn,
            model: 'sonnet',
            timeoutMs: 1000,
        })({
            ...X_REQUEST,
            jsonSchema: { type: 'object' },
        }, signal);

        fake.close('{"is_error":false,"result":"","structured_output":{}}', '');

        await expect(run).resolves.toMatchObject({ result: '{}' });
        const schemaArgs = fake.args.slice(-2);

        expect(schemaArgs).toEqual([
            '--json-schema',
            '{"type":"object"}',
        ]);
    });

    it('runs the model and effort of the request without tools', async () => {
        const { fake, spawn } = createFakeClaude();
        const run = createPromptRunner({
            spawnClaude: spawn,
            model: 'sonnet',
            timeoutMs: 1000,
        })({
            ...X_REQUEST,
            model: 'haiku',
            reasoningEffort: 'low',
            toolsEnabled: false,
        }, signal);

        fake.close('{"is_error":false,"result":"Milk"}', '');

        await expect(run).resolves.toMatchObject({ result: 'Milk' });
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
            '--effort',
            'low',
        ]);
    });

    it('reports the end of stderr when there is no result', async () => {
        const { fake, spawn } = createFakeClaude();
        const run = createPromptRunner({
            spawnClaude: spawn,
            model: 'sonnet',
            timeoutMs: 1000,
        })(X_REQUEST, signal);

        fake.close('', 'Invalid API key · Please run /login\n');

        await expect(run).rejects.toThrow('claude -p printed no result: Invalid API key · Please run /login');
    });

    it('stops a run that takes too long', async () => {
        const { fake, spawn } = createFakeClaude();
        const run = createPromptRunner({
            spawnClaude: spawn,
            model: 'sonnet',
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

        fake.close('{"is_error":false,"result":"late"}', '');

        await expect(run).rejects.toThrow('did not finish in 1000 ms');
    });

    it('stops the run when the caller cancels it, once the process has closed', async () => {
        const { fake, spawn } = createFakeClaude();
        const controller = new AbortController();
        const run = createPromptRunner({
            spawnClaude: spawn,
            model: 'sonnet',
            timeoutMs: 1000,
        })(X_REQUEST, controller.signal);

        controller.abort();
        expect(fake.killed).toBe(true);
        fake.close('', '');

        await expect(run).rejects.toThrow('The caller cancelled the run');
    });

    it('does not start a run that the caller has already cancelled', async () => {
        const { fake, spawn } = createFakeClaude();
        const controller = new AbortController();

        controller.abort();
        const run = createPromptRunner({
            spawnClaude: spawn,
            model: 'sonnet',
            timeoutMs: 1000,
        })(X_REQUEST, controller.signal);

        await expect(run).rejects.toThrow('The caller cancelled the run');
        expect(fake.args).toEqual([]);
    });

    it('fails when the CLI cannot start', async () => {
        const { fake, spawn } = createFakeClaude();
        const run = createPromptRunner({
            spawnClaude: spawn,
            model: 'sonnet',
            timeoutMs: 1000,
        })(X_REQUEST, signal);

        fake.fail(new Error('spawn claude ENOENT'));

        await expect(run).rejects.toThrow('ENOENT');
    });
});
