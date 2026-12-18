import {
    describe, expect, it,
} from 'vitest';

import { createCommandExecution } from '../commands/CommandExecution';

import { withExclusiveFileWrite, withExclusiveFileWrites } from './withExclusiveFileWrite';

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
