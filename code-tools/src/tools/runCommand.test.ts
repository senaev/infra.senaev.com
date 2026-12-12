import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { OperationManager } from 'senaev-utils/src/operations/OperationManager';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { fakeRunProcess } from '../process/test-utils/fakeRunProcess.test-util';

import { createTestRepositories, type TestRepositories } from './createTestRepositories.test-util';
import { runCommand } from './runCommand';
import { runTool } from './runTool';

vi.mock('../process/runProcess', async () => {
    const { fakeRunProcess: fake } = await import('../process/test-utils/fakeRunProcess.test-util.js');

    return { runProcess: fake.runProcess };
});

const { runProcess } = fakeRunProcess;

let repos: TestRepositories;

beforeEach(async () => {
    repos = await createTestRepositories({
        demo: {
            'AGENTS.md': '# Rules\n',
            'src/index.ts': 'export {};\n',
        },
    });
});

afterEach(async () => {
    await repos.remove();
    fakeRunProcess.reset();
    vi.useRealTimers();
});

describe('runCommand', () => {
    it('runs the command with bash in the folder and returns a failing exit code as a result', async () => {
        const log = vi.fn();
        const execution = createCommandExecution({ log });

        fakeRunProcess.nextExits({
            exitCode: 7,
            stdout: 'hello',
            stderr: 'problem',
        });

        const result = await runCommand(repos.config, {
            cwd: repos.path('demo'),
            command: 'printf hello; printf problem >&2; exit 7',
        }, execution);

        expect(result).toEqual({
            cwd: repos.path('demo'),
            exitCode: 7,
            signal: null,
            timedOut: false,
            durationMs: 1,
            stdout: 'hello',
            stderr: 'problem',
            outputTruncated: false,
        });
        // Not a login shell: Debian's /etc/profile would replace the container's PATH.
        expect(runProcess).toHaveBeenCalledWith('bash', [
            '-c',
            'printf hello; printf problem >&2; exit 7',
        ], {
            cwd: repos.path('demo'),
            signal: execution.signal,
            onOutput: log,
            maxOutputChars: expect.any(Number),
            env: repos.config.commandEnv,
        });
    });

    it('runs at a normalized path, also outside any git repository', async () => {
        const result = await runTool(repos.config, {
            cwd: `${repos.path('demo', 'src/../..')}/`,
            command: 'pwd',
        });

        expect(result.cwd).toBe(repos.root);
        expect(runProcess.mock.calls[0]?.[2]).toMatchObject({ cwd: repos.root });
    });

    it('rejects a cancelled execution before starting a shell', async () => {
        const controller = new AbortController();
        const reason = new Error('cancel before admission');

        controller.abort(reason);
        const execution = createCommandExecution({ signal: controller.signal });
        const run = runCommand(repos.config, {
            cwd: repos.path('demo'),
            command: 'touch should-not-exist',
        }, execution);

        await expect(run).rejects.toBe(reason);
        expect(runProcess).not.toHaveBeenCalled();
    });

    it('passes cancellation of a running shell on and rejects with its reason', async () => {
        const controller = new AbortController();
        const reason = new Error('standalone cancellation');
        const execution = createCommandExecution({ signal: controller.signal });

        fakeRunProcess.nextRunsUntilAborted();
        const run = runCommand(repos.config, {
            cwd: repos.path('demo'),
            command: 'sleep 30',
        }, execution);

        await vi.waitFor(() => expect(runProcess).toHaveBeenCalled());
        controller.abort(reason);

        await expect(run).rejects.toBe(reason);
    });

    it('stops a command under the common execution deadline', async () => {
        vi.useFakeTimers();
        fakeRunProcess.nextRunsUntilAborted();
        const manager = new OperationManager('test');
        const args = {
            cwd: repos.path('demo'),
            command: 'sleep 30',
            timeoutSeconds: 1,
        };

        try {
            const launched = manager.launch({
                tool: 'run',
                args,
                run: (execution) => runCommand(repos.config, {
                    cwd: args.cwd,
                    command: args.command,
                }, execution),
            });

            await vi.advanceTimersByTimeAsync(1000);

            await expect(launched).resolves.toMatchObject({
                code: 'timed_out',
                operation: { state: 'timed_out' },
            });
        } finally {
            await manager.close();
        }
    });

    it('refuses a folder that does not exist, a file and a relative folder', async () => {
        const runToolResult2 = runTool(repos.config, {
            cwd: repos.path('nope'),
            command: 'true',
        });

        await expect(runToolResult2).rejects.toMatchObject({ code: 'not_found' });
        const runToolResult3 = runTool(repos.config, {
            cwd: repos.path('demo', 'AGENTS.md'),
            command: 'true',
        });

        await expect(runToolResult3).rejects.toMatchObject({ code: 'not_found' });
        const runToolResult = runTool(repos.config, {
            cwd: 'demo',
            command: 'true',
        });

        await expect(runToolResult).rejects.toMatchObject({ code: 'invalid_arguments' });
        expect(runProcess).not.toHaveBeenCalled();
    });
});
