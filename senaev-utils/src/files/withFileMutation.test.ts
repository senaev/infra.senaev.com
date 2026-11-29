import {
    describe, expect, it,
} from 'vitest';

import { createCommandExecution } from '../commands/CommandExecution';

import { withFileMutation, withFileMutations } from './withFileMutation';

describe('mutation write sets', () => {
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
        const running = withFileMutations([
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
        const withFileMutationsResult2 = withFileMutations([
            'c',
            'b',
        ], () => {
            return Promise.resolve('overlap');
        }, commandExecution3);

        await expect(withFileMutationsResult2).rejects.toMatchObject({ code: 'conflict' });
        const commandExecution = createCommandExecution();
        const withFileMutationResult = await withFileMutation('c', () => {
            return Promise.resolve('independent');
        }, commandExecution);

        expect(withFileMutationResult).toBe('independent');
        const failure = expect(running).rejects.toThrow('write failed');

        release();
        await failure;
        const commandExecution2 = createCommandExecution();
        const withFileMutationsResult = await withFileMutations([
            'a',
            'b',
        ], () => {
            return Promise.resolve('released');
        }, commandExecution2);

        expect(withFileMutationsResult).toBe('released');
    });
});
