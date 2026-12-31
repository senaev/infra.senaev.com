import { setImmediate } from 'node:timers/promises';

import {
    describe, expect, it, vi,
} from 'vitest';

import { createCommandExecution } from '../commands/CommandExecution';

import {
    withExclusiveFileWrite, withExclusiveFileWrites, withSharedFileRead,
} from './withExclusiveFileWrite';

/** A read or a write that runs until the test finishes it. */
function createRun() {
    const { promise, resolve } = Promise.withResolvers<void>();

    return {
        run: vi.fn(() => promise),
        finish: resolve,
    };
}

describe('withSharedFileRead', () => {
    it('waits for a write of the same file by another command, and not for a write of another file', async () => {
        const write = createRun();
        const read = vi.fn(() => Promise.resolve('read'));
        const writing = withExclusiveFileWrite({
            path: 'f',
            execution: createCommandExecution(),
            run: write.run,
        });

        await setImmediate();
        const reading = withSharedFileRead({
            path: 'f',
            execution: createCommandExecution(),
            run: read,
        });
        const otherResult = await withSharedFileRead({
            path: 'g',
            execution: createCommandExecution(),
            run: () => Promise.resolve('other'),
        });

        expect(otherResult).toBe('other');
        expect(read).not.toHaveBeenCalled();

        write.finish();
        await writing;
        const result = await reading;

        expect(result).toBe('read');
    });

    it('runs together with other reads, and a write waits for all of them, also after a failed one', async () => {
        const first = createRun();
        const second = createRun();
        const write = vi.fn(() => Promise.resolve());
        const startRead = (run: () => Promise<void>) => withSharedFileRead({
            path: 'f',
            execution: createCommandExecution(),
            run,
        });
        const failing = startRead(() => Promise.reject(new Error('read failed')));

        await expect(failing).rejects.toThrow('read failed');
        const firstReading = startRead(first.run);
        const secondReading = startRead(second.run);

        expect(first.run).toHaveBeenCalled();
        expect(second.run).toHaveBeenCalled();
        const writing = withExclusiveFileWrite({
            path: 'f',
            execution: createCommandExecution(),
            run: write,
        });

        first.finish();
        await firstReading;
        await setImmediate();
        expect(write).not.toHaveBeenCalled();

        second.finish();
        await secondReading;
        await writing;
        expect(write).toHaveBeenCalled();
    });

    it('waits for a write that itself still waits for older reads, so reads cannot delay a write forever', async () => {
        const olderRead = createRun();
        const order: string[] = [];
        const olderReading = withSharedFileRead({
            path: 'f',
            execution: createCommandExecution(),
            run: olderRead.run,
        });
        const writing = withExclusiveFileWrite({
            path: 'f',
            execution: createCommandExecution(),
            run: () => {
                order.push('write');

                return Promise.resolve();
            },
        });

        await setImmediate();
        const newerReading = withSharedFileRead({
            path: 'f',
            execution: createCommandExecution(),
            run: () => {
                order.push('newer read');

                return Promise.resolve();
            },
        });

        olderRead.finish();
        await Promise.all([
            olderReading,
            writing,
            newerReading,
        ]);

        expect(order).toEqual([
            'write',
            'newer read',
        ]);
    });

    it('does not wait for a write of the same command', async () => {
        const execution = createCommandExecution();

        const result = await withExclusiveFileWrite({
            path: 'f',
            execution,
            run: () => withSharedFileRead({
                path: 'f',
                execution,
                run: () => Promise.resolve('read'),
            }),
        });

        expect(result).toBe('read');
    });
});

describe('withExclusiveFileWrites', () => {
    it('rejects overlaps atomically, permits independent files, and releases every reservation after failure', async () => {
        let release = () => {};
        let started = () => {};
        const ready = new Promise<void>((resolve) => {
            started = resolve;
        });
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const commandExecution4 = createCommandExecution();
        const running = withExclusiveFileWrites({
            paths: [
                'a',
                'b',
                'a',
            ],
            execution: commandExecution4,
            run: async () => {
                started();
                await gate;
                throw new Error('write failed');
            },
        });

        await ready;
        const commandExecution3 = createCommandExecution();
        const overlappingWrite = withExclusiveFileWrites({
            paths: [
                'c',
                'b',
            ],
            execution: commandExecution3,
            run: () => Promise.resolve('overlap'),
        });

        await expect(overlappingWrite).rejects.toMatchObject({ code: 'conflict' });
        const commandExecution = createCommandExecution();
        const exclusiveWriteResult = await withExclusiveFileWrite({
            path: 'c',
            execution: commandExecution,
            run: () => Promise.resolve('independent'),
        });

        expect(exclusiveWriteResult).toBe('independent');
        const failure = expect(running).rejects.toThrow('write failed');

        release();
        await failure;
        const commandExecution2 = createCommandExecution();
        const releasedWrites = await withExclusiveFileWrites({
            paths: [
                'a',
                'b',
            ],
            execution: commandExecution2,
            run: () => Promise.resolve('released'),
        });

        expect(releasedWrites).toBe('released');
    });

    it('lets the execution that holds a path write it again, and keeps the path until the outer write ends', async () => {
        const execution = createCommandExecution();
        const other = createCommandExecution();

        const result = await withExclusiveFileWrites({
            paths: [
                'd',
                'e',
            ],
            execution,
            run: async () => {
                const inner = await withExclusiveFileWrite({
                    path: 'd',
                    execution,
                    run: () => Promise.resolve('inner'),
                });
                const otherWrite = withExclusiveFileWrite({
                    path: 'd',
                    execution: other,
                    run: () => Promise.resolve('other'),
                });

                await expect(otherWrite).rejects.toMatchObject({ code: 'conflict' });

                return inner;
            },
        });
        const afterwards = await withExclusiveFileWrite({
            path: 'd',
            execution: other,
            run: () => Promise.resolve('afterwards'),
        });

        expect(result).toBe('inner');
        expect(afterwards).toBe('afterwards');
    });
});
