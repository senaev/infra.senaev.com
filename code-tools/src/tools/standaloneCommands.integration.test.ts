import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createTestRepositories, type TestRepositories } from './createTestRepositories';
import { listCommand } from './listCommand';
import { patchCommand } from './patchCommand';
import { readCommand } from './readCommand';
import { runCommand } from './runCommand';
import { searchCommand } from './searchCommand';
import { writeCommand } from './writeCommand';

let repos: TestRepositories;

beforeEach(async () => {
    repos = await createTestRepositories({
        demo: {
            'sample.md': 'alpha\nbeta\n',
            'AGENTS.md': 'test rules',
        },
        source: { 'README.md': 'source' },
    });
});
afterEach(async () => {
    await repos.remove();
});

describe('standalone typed code commands', () => {
    it('runs all six commands with explicit capabilities without a manager', async () => {
        const ownChanges: string[] = [];
        const ownLog = vi.fn();
        const execution = createCommandExecution({
            log: ownLog,
            changedPath: (path) => {
                return ownChanges.push(path);
            },
        });
        const listed = await listCommand(repos.config, {
            folder: repos.path('demo'),
            glob: undefined,
            recursive: false,
            offset: 0,
            limit: 10,
        }, execution);

        const mappedItems = listed.entries.map((entry) => {
            return entry.path;
        });
        const pathResult = repos.path('demo', 'sample.md');

        expect(mappedItems).toContain(pathResult);
        const read = await readCommand(repos.config, {
            paths: [repos.path('demo', 'sample.md')],
            startLine: 1,
            lineCount: 1,
        }, execution);

        expect(read.files[0]).toMatchObject({
            content: 'alpha\n',
            hash: hashContent('alpha\nbeta\n'),
            nextStartLine: 2,
        });
        const search = await searchCommand(repos.config, {
            folder: repos.path('demo'),
            queries: ['alpha'],
            regex: false,
            caseSensitive: false,
            contextLines: 0,
            glob: undefined,
            maxMatchesPerFile: 3,
            offset: 0,
            limit: 10,
        }, execution);

        expect(search).toMatchObject({
            matchedFiles: 1,
            totalMatches: 1,
            files: [
                {
                    path: repos.path('demo', 'sample.md'),
                    snippet: '1:alpha',
                },
            ],
        });
        const created = repos.path('demo', 'created.md');
        const written = await writeCommand(repos.config, {
            path: created,
            content: 'created\n',
            expectedHash: undefined,
        }, execution);
        const patched = await patchCommand(repos.config, {
            path: created,
            expectedHash: written.hash,
            operations: [
                {
                    find: 'created',
                    replace: 'changed',
                },
            ],
        }, execution);

        const hashContentResult = hashContent('changed\n');

        expect(patched.hash).toBe(hashContentResult);
        const patchCommandResult = patchCommand(repos.config, {
            path: created,
            expectedHash: written.hash,
            operations: [
                {
                    find: 'changed',
                    replace: 'stale',
                },
            ],
        }, execution);

        await expect(patchCommandResult).rejects.toMatchObject({ code: 'conflict' });
        const patchCommandResult2 = patchCommand(repos.config, {
            path: created,
            expectedHash: patched.hash,
            operations: [
                {
                    find: 'changed',
                    replace: 'partial',
                },
                {
                    find: 'missing',
                    replace: 'bad',
                },
            ],
        }, execution);

        await expect(patchCommandResult2).rejects.toMatchObject({ code: 'not_found' });
        const contents = await readFile(created, 'utf8');

        expect(contents).toBe('changed\n');
        expect(ownChanges).toEqual([
            created,
            created,
        ]);
        const command = await runCommand(repos.config, {
            cwd: repos.path('demo'),
            command: 'printf direct',
        }, execution);

        expect(command).toMatchObject({
            cwd: repos.path('demo'),
            stdout: 'direct',
        });
        expect(ownLog).toHaveBeenCalledWith('stdout', 'direct');
    }, 30000);

    it('pre-aborted execution starts none of the six business commands', async () => {
        const controller = new AbortController();
        const reason = new Error('cancel before business work');
        const changedPath = vi.fn();
        const log = vi.fn();

        controller.abort(reason);
        const execution = createCommandExecution({
            signal: controller.signal,
            changedPath,
            log,
        });
        const commands = [
            () => {
                return listCommand(repos.config, {
                    folder: repos.path('demo'),
                    glob: undefined,
                    recursive: false,
                    offset: 0,
                    limit: 10,
                }, execution);
            },
            () => {
                return readCommand(repos.config, {
                    paths: [repos.path('demo', 'sample.md')],
                    startLine: 1,
                    lineCount: 1,
                }, execution);
            },
            () => {
                return searchCommand(repos.config, {
                    folder: repos.path('demo'),
                    queries: ['alpha'],
                    regex: false,
                    caseSensitive: false,
                    contextLines: 0,
                    glob: undefined,
                    maxMatchesPerFile: 1,
                    offset: 0,
                    limit: 1,
                }, execution);
            },
            () => {
                return writeCommand(repos.config, {
                    path: repos.path('demo', 'never.md'),
                    content: 'never',
                    expectedHash: undefined,
                }, execution);
            },
            () => {
                return patchCommand(repos.config, {
                    path: repos.path('demo', 'sample.md'),
                    expectedHash: hashContent('alpha\nbeta\n'),
                    operations: [
                        {
                            find: 'alpha',
                            replace: 'never',
                        },
                    ],
                }, execution);
            },
            () => {
                return runCommand(repos.config, {
                    cwd: repos.path('demo'),
                    command: 'touch never-run',
                }, execution);
            },
        ];
        const mappedItems = commands.map((run) => {
            return run();
        });
        const results = await Promise.allSettled(mappedItems);

        const allMatch = results.every((result) => {
            return result.status === 'rejected' && result.reason === reason;
        });

        expect(allMatch).toBe(true);
        expect(changedPath).not.toHaveBeenCalled();
        expect(log).not.toHaveBeenCalled();
        const sortedItems = (await readdir(repos.root)).sort();

        expect(sortedItems).toEqual([
            'demo',
            'source',
        ]);
        const pathResult2 = repos.path('demo');
        const sortedItems2 = (await readdir(pathResult2)).sort();

        expect(sortedItems2).toEqual([
            '.git',
            'AGENTS.md',
            'sample.md',
        ]);
        const pathResult = repos.path('demo', 'sample.md');
        const contents = await readFile(pathResult, 'utf8');

        expect(contents).toBe('alpha\nbeta\n');
    });

    it('validates paths when typed commands are called without the input adapter', async () => {
        const execution = createCommandExecution();

        const writeCommandResult = writeCommand(repos.config, {
            path: 'demo/relative.md',
            content: 'bad',
            expectedHash: undefined,
        }, execution);

        await expect(writeCommandResult).rejects.toMatchObject({ code: 'invalid_arguments' });
        const command = readCommand(repos.config, {
            paths: [`${repos.path('demo')}\0/sample.md`],
            startLine: 1,
            lineCount: 10,
        }, execution);

        await expect(command).rejects.toMatchObject({ code: 'invalid_arguments' });
        const listCommandResult = listCommand(repos.config, {
            folder: 'demo',
            glob: undefined,
            recursive: false,
            offset: 0,
            limit: 10,
        }, execution);

        await expect(listCommandResult).rejects.toMatchObject({ code: 'invalid_arguments' });
        const runCommandResult = runCommand(repos.config, {
            cwd: repos.path('missing'),
            command: 'true',
        }, execution);

        await expect(runCommandResult).rejects.toMatchObject({ code: 'not_found' });
        const sortedItems = (await readdir(repos.root)).sort();

        expect(sortedItems).toEqual([
            'demo',
            'source',
        ]);
        const cwd = process.cwd();
        const joined = join(cwd, 'demo/relative.md');
        const exists = existsSync(joined);

        expect(exists).toBe(false);
    });
});
