import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { fakeRunProcess } from '../process/test-utils/fakeRunProcess.test-util';

import { createTestRepositories, type TestRepositories } from './createTestRepositories.test-util';
import { listTool } from './listTool';

vi.mock('../process/runProcess', async () => {
    const { fakeRunProcess: fake } = await import('../process/test-utils/fakeRunProcess.test-util.js');

    return { runProcess: fake.runProcess };
});

let repos: TestRepositories;

beforeEach(async () => {
    repos = await createTestRepositories({ demo: { 'README.md': '# Demo\n' } });
});
afterEach(async () => {
    await repos.remove();
    fakeRunProcess.reset();
});

function listRecursively() {
    return listTool(repos.config, {
        folder: repos.path('demo'),
        recursive: true,
    });
}

describe('listFiles with a failing ripgrep', () => {
    it('fails when ripgrep exits with an error and lists nothing', async () => {
        fakeRunProcess.nextExits({
            exitCode: 2,
            stderr: 'rg: broken\n',
        });

        const listed = listRecursively();

        await expect(listed).rejects.toMatchObject({
            code: 'command_failed',
            message: expect.stringContaining('rg: broken'),
        });
    });

    it('returns the partial files with the ripgrep errors as warnings', async () => {
        fakeRunProcess.nextExits({
            exitCode: 2,
            stdout: 'b.txt\0a.txt\0',
            stderr: 'rg: ./secret: Permission denied\n',
        });

        const result = await listRecursively();

        const mappedItems = result.entries.map((entry) => entry.path);

        expect(mappedItems).toEqual([
            repos.path('demo', 'a.txt'),
            repos.path('demo', 'b.txt'),
        ]);
        expect(result.warnings).toBe('rg: ./secret: Permission denied');
    });

    it('fails when ripgrep is stopped by a signal', async () => {
        fakeRunProcess.nextExits({
            exitCode: null,
            signal: 'SIGKILL',
            stdout: 'a.txt\0',
        });

        const listed = listRecursively();

        await expect(listed).rejects.toMatchObject({
            code: 'command_failed',
            message: expect.stringContaining('SIGKILL'),
        });
    });

    it('fails when the output of ripgrep is truncated', async () => {
        fakeRunProcess.nextExits({
            stdout: 'a.txt\0',
            outputTruncated: true,
        });

        const listed = listRecursively();

        await expect(listed).rejects.toMatchObject({
            code: 'command_failed',
            message: expect.stringContaining('too many files'),
        });
    });
});
