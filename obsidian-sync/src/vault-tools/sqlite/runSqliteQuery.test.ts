import { EventEmitter } from 'node:events';
import { join } from 'node:path';

import {
    afterEach, expect, it, vi,
} from 'vitest';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import { runSqliteQuery, type SqliteQueryInput } from './runSqliteQuery';

const { spawn } = vi.hoisted(() => {
    return { spawn: vi.fn() };
});

vi.mock('node:child_process', () => {
    return { spawn };
});

const input: SqliteQueryInput = {
    databases: [],
    writable: null,
    sql: 'SELECT 1',
    params: [],
    maxRows: 1,
};

function childProcess() {
    const child = Object.assign(new EventEmitter(), {
        stdout: Object.assign(new EventEmitter(), { setEncoding: vi.fn() }),
        stdin: Object.assign(new EventEmitter(), { end: vi.fn() }),
        kill: vi.fn(),
    });

    spawn.mockReturnValue(child);

    return child;
}

afterEach(() => {
    vi.clearAllMocks();
});

it('lets the worker read only its own code and the shared function list', async () => {
    const child = childProcess();
    const execution = createCommandExecution();
    const pending = runSqliteQuery(input, execution);
    const output = JSON.stringify({ result: { rows: [[1]] } });

    child.stdout.emit('data', output);
    child.emit('close', 0);
    const result = await pending;

    expect(result).toEqual({ rows: [[1]] });
    const worker = join(__dirname, 'sqliteQueryWorker.cjs');
    const functions = join(__dirname, '..', 'queryWorker', 'allowedSqlFunctions.cjs');
    const quoting = join(__dirname, '..', 'queryWorker', 'quoteSqlIdentifier.cjs');
    const options = expect.objectContaining({
        env: {
            NODE_NO_WARNINGS: '1',
            DD_INSTRUMENT_SERVICE_WITH_APM: 'false',
        },
    });

    expect(spawn).toHaveBeenCalledWith(process.execPath, [
        '--permission',
        `--allow-fs-read=${worker}`,
        `--allow-fs-read=${functions}`,
        `--allow-fs-read=${quoting}`,
        '--max-old-space-size=64',
        '--disable-proto=throw',
        worker,
    ], options);
    const stdin = JSON.stringify(input);

    expect(child.stdin.end).toHaveBeenCalledWith(stdin);
});

it('caps the output of a read and names the engine in errors', async () => {
    const child = childProcess();
    const execution = createCommandExecution();
    const pending = runSqliteQuery(input, execution);
    const assertion = expect(pending).rejects.toThrow('SQLite query exceeded its output limit');
    const output = 'x'.repeat(263001);

    child.stdout.emit('data', output);
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
    child.emit('close', null);
    await assertion;
});
