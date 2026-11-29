import {
    mkdir, mkdtemp, readFile, rm, stat,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createCodeToolsConfig, type CodeToolsConfig } from './codeToolsConfig';
import { runCommand, type RunCommandResult } from './runCommand';

let root: string;
let config: CodeToolsConfig;

beforeEach(async () => {
    const tmpdirResult = tmpdir();
    const joined2 = join(tmpdirResult, 'typed-run-command-');

    root = await mkdtemp(joined2);
    const joined = join(root, 'demo');

    await mkdir(joined);
    config = createCodeToolsConfig();
});

afterEach(async () => {
    await rm(root, {
        recursive: true,
        force: true,
    });
});

describe('standalone typed run command', () => {
    it('returns typed output and exit status without an operation manager', async () => {
        const log = vi.fn();
        const cwd = join(root, 'demo');
        const execution = createCommandExecution({ log });
        const result: RunCommandResult = await runCommand(config, {
            cwd,
            command: 'printf hello; printf problem >&2; exit 7',
        }, execution);

        expect(result).toMatchObject({
            cwd: join(root, 'demo'),
            exitCode: 7,
            stdout: 'hello',
            stderr: 'problem',
            timedOut: false,
        });
        expect(log).toHaveBeenCalledWith('stdout', 'hello');
        expect(log).toHaveBeenCalledWith('stderr', 'problem');
    });

    it('rejects pre-aborted execution before starting a shell or publishing its marker', async () => {
        const controller = new AbortController();
        const reason = new Error('cancel before admission');

        controller.abort(reason);
        const cwd = join(root, 'demo');
        const execution = createCommandExecution({ signal: controller.signal });
        const run = runCommand(config, {
            cwd,
            command: 'touch should-not-exist',
        }, execution);

        await expect(run).rejects.toBe(reason);
        const joined = join(root, 'demo/should-not-exist');
        const stats = stat(joined);

        await expect(stats).rejects.toMatchObject({ code: 'ENOENT' });
    });

    it('waits for cooperative group cleanup when a standalone caller cancels a running shell', async () => {
        const controller = new AbortController();
        const log = vi.fn();
        const reason = new Error('standalone cancellation');
        const cwd = join(root, 'demo');
        const commandExecution = createCommandExecution({
            signal: controller.signal,
            log,
        });
        const execution = runCommand(config, {
            cwd,
            command: 'trap \'wait; exit 0\' TERM; sleep 30 & echo $$ > shell.pid; printf ready; wait',
        }, commandExecution);
        const observed = execution.then((result) => {
            return { result };
        }, (error: unknown) => {
            return { error };
        });

        try {
            await vi.waitFor(() => {
                return expect(log).toHaveBeenCalledWith('stdout', 'ready');
            }, { timeout: 10000 });
            const joined = join(root, 'demo/shell.pid');
            const trimmed = (await readFile(joined, 'utf8')).trim();
            const pid = Number(trimmed);

            expect(Number.isInteger(pid) && pid > 0).toBe(true);
            controller.abort(reason);
            expect(await observed).toEqual({ error: reason });
            const expectedObject = expect.objectContaining({ code: 'ESRCH' });

            expect(() => {
                return process.kill(-pid, 0);
            }).toThrow(expectedObject);
        } finally {
            controller.abort(reason);
            await observed;
        }
    }, 15000);
});
