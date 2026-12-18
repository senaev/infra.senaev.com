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
        const running = withExclusiveFileWrites([
            'a',
            'b',
            'a',
        ], async () => {
            started();
            await gate;
            throw new Error('write failed');
        }, commandExecution4);

        await ready;
        const commandExecution3 = createCommandExecution();
        const overlappingWrite = withExclusiveFileWrites([
            'c',
            'b',
        ], () => Promise.resolve('overlap'), commandExecution3);

        await expect(overlappingWrite).rejects.toMatchObject({ code: 'conflict' });
        const commandExecution = createCommandExecution();
        const exclusiveWriteResult = await withExclusiveFileWrite('c', () => Promise.resolve('independent'), commandExecution);

        expect(exclusiveWriteResult).toBe('independent');
        const failure = expect(running).rejects.toThrow('write failed');

        release();
        await failure;
        const commandExecution2 = createCommandExecution();
        const releasedWrites = await withExclusiveFileWrites([
            'a',
            'b',
        ], () => Promise.resolve('released'), commandExecution2);

        expect(releasedWrites).toBe('released');
    });

    it('lets the execution that holds a path write it again, and keeps the path until the outer write ends', async () => {
        const execution = createCommandExecution();
        const other = createCommandExecution();

        const result = await withExclusiveFileWrites([
            'd',
            'e',
        ], async () => {
            const inner = await withExclusiveFileWrite('d', () => Promise.resolve('inner'), execution);
            const otherWrite = withExclusiveFileWrite('d', () => Promise.resolve('other'), other);

            await expect(otherWrite).rejects.toMatchObject({ code: 'conflict' });

            return inner;
        }, execution);
        const afterwards = await withExclusiveFileWrite('d', () => Promise.resolve('afterwards'), other);

        expect(result).toBe('inner');
        expect(afterwards).toBe('afterwards');
    });
});
