import {
    afterEach, expect, it, vi,
} from 'vitest';
import { createCommandExecution, type CommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import { runQueryWorker } from './runQueryWorker';
import { createFakeChildProcess } from './test-utils/createFakeChildProcess.test-util';

const { spawn } = vi.hoisted(() => {
    return { spawn: vi.fn() };
});

vi.mock('node:child_process', () => {
    return { spawn };
});

function startWorker(execution: CommandExecution) {
    const child = createFakeChildProcess();

    spawn.mockReturnValue(child);
    const pending = runQueryWorker({
        worker: '/worker.cjs',
        readablePaths: [],
        input: {},
        maxOutputBytes: 10,
        label: 'Test query',
        execution,
    });

    return {
        child,
        pending,
    };
}

afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
});

it('kills on timeout but waits for close before settling', async () => {
    vi.useFakeTimers();
    const execution = createCommandExecution();
    const { child, pending } = startWorker(execution);
    const assertion = expect(pending).rejects.toThrow('Test query exceeded its 5 second deadline');
    const settled = vi.fn();

    void pending.catch(settled);
    await vi.advanceTimersByTimeAsync(4999);
    expect(child.kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
    expect(settled).not.toHaveBeenCalled();
    child.emit('close', null);
    await assertion;
    const timerCount = vi.getTimerCount();

    expect(timerCount).toBe(0);
});

it('counts the output limit in bytes, not in characters', async () => {
    const execution = createCommandExecution();
    const { child, pending } = startWorker(execution);
    const assertion = expect(pending).rejects.toThrow('Test query exceeded its output limit');

    child.stdout.emit('data', 'ééééé');
    expect(child.kill).not.toHaveBeenCalled();
    child.stdout.emit('data', 'é');
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
    child.emit('close', null);
    await assertion;
});

it.each([
    {
        mode: 'stdin',
        message: 'closed its input',
    },
    {
        mode: 'spawn',
        message: 'spawn failed',
    },
    {
        mode: 'invalid_json',
        message: 'JSON',
    },
    {
        mode: 'exit',
        message: 'failed or exceeded resource limits',
    },
])('handles $mode failures without leaking timers', async ({ mode, message }) => {
    vi.useFakeTimers();
    const execution = createCommandExecution();
    const { child, pending } = startWorker(execution);
    const assertion = expect(pending).rejects.toThrow(message);

    if (mode === 'stdin') {
        child.stdin.emit('error', new Error('closed'));
    }

    if (mode === 'spawn') {
        child.emit('error', new Error('spawn failed'));
    }

    if (mode === 'invalid_json') {
        child.stdout.emit('data', '{');
    }

    child.emit('close', mode === 'exit' ? 1 : 0);
    await assertion;
    const timerCount = vi.getTimerCount();

    expect(timerCount).toBe(0);
});

it('kills on cancellation and does not spawn for a previously cancelled request', async () => {
    const controller = new AbortController();
    const execution = createCommandExecution({ signal: controller.signal });
    const { child, pending } = startWorker(execution);
    const assertion = expect(pending).rejects.toThrow('cancelled');

    controller.abort(new Error('cancelled'));
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
    child.emit('close', null);
    await assertion;
    const { pending: cancelledBefore } = startWorker(execution);

    await expect(cancelledBefore).rejects.toThrow('cancelled');
    expect(spawn).toHaveBeenCalledTimes(1);
});
