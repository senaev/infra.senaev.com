import {
    describe, expect, it,
} from 'vitest';

import { createCommandExecution } from '../commands/CommandExecution';

import { createFileDiff } from './createFileDiff';
import { createFileDiffAsync } from './createFileDiffAsync';

describe('createFileDiffAsync', { timeout: 15000 }, () => {
    it.each([
        {
            before: 'a\nb\n',
            after: 'a\nc\n',
        },
        {
            before: '',
            after: 'small create\n',
        },
        {
            before: 'small delete\n',
            after: '',
        },
        {
            before: '',
            after: (`${'x'.repeat(100)}\n`).repeat(300),
        },
        {
            before: 'unchanged',
            after: 'unchanged',
        },
    ])('uses the same headers, context and truncation as the synchronous core', async ({ before, after }) => {
        const commandExecution = createCommandExecution();
        const fileDiffAsync = await createFileDiffAsync('Note.md', before, after, commandExecution);
        const fileDiff = createFileDiff('Note.md', before, after);

        expect(fileDiffAsync).toEqual(fileDiff);
    });

    it('rejects an already aborted context before creating a worker', async () => {
        const controller = new AbortController();
        const reason = new Error('cancelled');

        controller.abort(reason);
        const commandExecution = createCommandExecution({ signal: controller.signal });
        const fileDiffAsync = createFileDiffAsync('Note.md', 'before', 'after', commandExecution);

        await expect(fileDiffAsync).rejects.toBe(reason);
    });
});
