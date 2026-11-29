import {
    describe, expect, it,
} from 'vitest';

import { createCommandExecution } from '../commands/CommandExecution';

import { replaceExactlyOnce, replaceExactlyOnceAsync } from './textEdits';
import { createLineOffsets, createLineOffsetsAsync } from './textLines';

describe('shared text operations', () => {
    it.each([
        '',
        'one',
        'one\n',
        '\none\nlast',
        'a\n\n',
    ])('keeps synchronous and cooperative line boundaries equal for %j', async (content) => {
        const lineOffsetsAsync = await createLineOffsetsAsync(content, () => {
            return Promise.resolve();
        });
        const lineOffsets = createLineOffsets(content);

        expect(lineOffsetsAsync).toEqual(lineOffsets);
    });

    it('uses the same exact replacement semantics in sync and async consumers', async () => {
        const content = 'До\nunique\nПосле';

        const replaceExactlyOnceAsyncResult = await replaceExactlyOnceAsync(content, 'unique', 'новое', {
            documentName: 'note',
            execution: createCommandExecution(),
        });
        const replaceExactlyOnceResult = replaceExactlyOnce(content, 'unique', 'новое', 'note');

        expect(replaceExactlyOnceAsyncResult).toBe(replaceExactlyOnceResult);
    });

    it.each([
        [
            'missing',
            'not_found',
            undefined,
        ],
        [
            'x',
            'ambiguous',
            {
                lines: [
                    1,
                    2,
                    3,
                ],
            },
        ],
    ])('preserves shared %s diagnostics', async (find, code, details) => {
        const content = 'x\nx\nx';
        let synchronous: unknown;

        try {
            replaceExactlyOnce(content, find, 'new', 'note');
        } catch (error) {
            synchronous = error;
        }

        expect(synchronous).toMatchObject({
            code,
            ...(details ? { details } : {}),
        });
        const replaceExactlyOnceAsyncResult = replaceExactlyOnceAsync(content, find, 'new', {
            documentName: 'note',
            execution: createCommandExecution(),
        });

        await expect(replaceExactlyOnceAsyncResult).rejects.toMatchObject(synchronous as Error);
    });
});
