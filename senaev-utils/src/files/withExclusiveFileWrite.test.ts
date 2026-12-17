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
});
