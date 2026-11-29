import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createCommandExecution, type CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import {
    afterEach, beforeEach, describe, expect, it,
} from 'vitest';

import { assertExistingFile, assertExistingFolder } from './fileAccess';

let root: string;

beforeEach(async () => {
    const tmpdirResult = tmpdir();
    const joined = join(tmpdirResult, 'file-access-cancel-regression-');

    root = await mkdtemp(joined);
});
afterEach(async () => {
    await rm(root, {
        recursive: true,
        force: true,
    });
});

/** Aborts with `reason` while the path check after the first checkpoint runs. */
function abortDuringPathCheck(controller: AbortController, reason: unknown): CommandExecution {
    const base = createCommandExecution({ signal: controller.signal });

    return {
        ...base,
        checkpoint: async () => {
            await base.checkpoint();
            queueMicrotask(() => {
                return controller.abort(reason);
            });
        },
    };
}

describe.each([
    [
        'assertExistingFolder',
        assertExistingFolder,
    ],
    [
        'assertExistingFile',
        assertExistingFile,
    ],
])('%s', (_name, assertExisting) => {
    it('keeps an ENOENT-shaped abort reason as the abort reason', async () => {
        const controller = new AbortController();
        const reason = Object.assign(new Error('cancelled during path checking'), { code: 'ENOENT' });

        const joined = join(root, 'missing');
        const abortDuringPathCheckResult = abortDuringPathCheck(controller, reason);
        const assertExistingResult = assertExisting(joined, abortDuringPathCheckResult);

        await expect(assertExistingResult).rejects.toBe(reason);
        expect(controller.signal.aborted).toBe(true);
    });

    it('reports a missing path as not_found', async () => {
        const joined = join(root, 'missing');
        const commandExecution = createCommandExecution();
        const assertExistingResult = assertExisting(joined, commandExecution);

        await expect(assertExistingResult).rejects.toMatchObject({ code: 'not_found' });
    });
});
