import { mkdir } from 'node:fs/promises';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { fakeRunProcess } from '../process/test-utils/fakeRunProcess.test-util';
import { ripgrepJson } from '../process/test-utils/processResult.test-util';

import { createTestRepositories, type TestRepositories } from './createTestRepositories.test-util';
import { searchTool } from './searchTool';
import { formatSnippet } from './searchCommand';

vi.mock('../process/runProcess', async () => {
    const { fakeRunProcess: fake } = await import('../process/test-utils/fakeRunProcess.test-util.js');

    return { runProcess: fake.runProcess };
});

const { runProcess } = fakeRunProcess;

let repos: TestRepositories;

beforeEach(async () => {
    repos = await createTestRepositories({
        demo: { 'src/api.ts': 'export function fetchUser() {}\n' },
    });
});

afterEach(async () => {
    await repos.remove();
    fakeRunProcess.reset();
});

/** The arguments of the only ripgrep run. */
function ripgrepArgs(): string[] {
    expect(runProcess).toHaveBeenCalledTimes(1);
    expect(runProcess.mock.calls[0]?.[0]).toBe('rg');

    return runProcess.mock.calls[0]?.[1] as string[];
}

describe('formatSnippet', () => {
    it('shows matches with context in ripgrep style and joins close parts', async () => {
        const lines = [
            {
                line: 1,
                text: 'a',
                isMatch: false,
            },
            {
                line: 2,
                text: 'hit',
                isMatch: true,
            },
            {
                line: 3,
                text: 'b',
                isMatch: false,
            },
            {
                line: 9,
                text: 'hit',
                isMatch: true,
            },
        ];

        const commandExecution2 = createCommandExecution();
        const formattedSnippet2 = await formatSnippet(lines, 5, 1, commandExecution2);

        expect(formattedSnippet2).toBe('1-a\n2:hit\n3-b\n--\n9:hit');
        const commandExecution = createCommandExecution();
        const formattedSnippet = await formatSnippet(lines, 1, 0, commandExecution);

        expect(formattedSnippet).toBe('2:hit');
    });
});

describe('searchTool', () => {
    it('runs ripgrep in the folder for literal text, with absolute paths and line numbers', async () => {
        fakeRunProcess.nextExits({
            stdout: ripgrepJson([
                {
                    path: 'src/api.ts',
                    line: 3,
                    text: 'export function fetchUser() {}',
                    start: 16,
                },
                {
                    path: 'src/api.ts',
                    line: 6,
                    text: 'fetchUser();',
                },
            ]),
        });

        const result = await searchTool(repos.config, {
            folder: repos.path('demo'),
            queries: ['fetchUser('],
            contextLines: 0,
        });

        expect(result).toMatchObject({
            folder: repos.path('demo'),
            matchedFiles: 1,
            totalMatches: 2,
            truncated: false,
            files: [
                {
                    path: repos.path('demo', 'src/api.ts'),
                    matchCount: 2,
                    omittedMatches: 0,
                    snippet: '3:export function fetchUser() {}\n--\n6:fetchUser();',
                },
            ],
        });
        const demo = repos.path('demo');
        const anyArgs = expect.any(Array);
        const options = expect.objectContaining({
            cwd: demo,
            keep: 'start',
            env: repos.config.commandEnv,
        });

        expect(runProcess).toHaveBeenCalledWith('rg', anyArgs, options);
        const args = ripgrepArgs();

        // ripgrep's defaults keep .gitignore and skip symbolic links: nothing may turn them off.
        expect(args).toEqual([
            '--json',
            '--no-config',
            '--hidden',
            '--glob',
            '!.git',
            '--fixed-strings',
            '--ignore-case',
            '--context',
            '0',
            '--max-filesize',
            expect.any(String),
            '-e',
            'fetchUser(',
            '--',
            '.',
        ]);
    });

    it('searches dotfiles too, and limits the scope with a case-insensitive glob', async () => {
        fakeRunProcess.nextExits({
            stdout: ripgrepJson([
                {
                    path: '.github/ci.yml',
                    line: 1,
                    text: 'run: fetchUser',
                },
            ]),
        });

        const result = await searchTool(repos.config, {
            folder: repos.path('demo'),
            queries: ['fetchuser'],
            glob: '*.yml',
        });

        const mappedItems = result.files.map((file) => file.path);

        expect(mappedItems).toEqual([repos.path('demo', '.github/ci.yml')]);
        const args = ripgrepArgs();
        const globArgs = expect.arrayContaining([
            '--hidden',
            '--glob-case-insensitive',
            '--glob',
            '*.yml',
        ]);

        expect(args).toEqual(globArgs);
    });

    it('reads queries as literal text unless "regex" is true', async () => {
        fakeRunProcess.nextExits({
            stdout: ripgrepJson([
                {
                    path: 'api.ts',
                    line: 3,
                    text: 'export function fetchUser() {}',
                },
                {
                    path: 'api.ts',
                    line: 4,
                    text: 'export function fetchUsers() {}',
                },
                {
                    path: 'api.ts',
                    line: 6,
                    text: 'fetchUser();',
                },
            ]),
        });

        const regex = await searchTool(repos.config, {
            folder: repos.path('demo', 'src'),
            queries: ['fetchUsers?\\(\\)'],
            regex: true,
            caseSensitive: true,
            maxMatchesPerFile: 1,
            contextLines: 0,
        });

        expect(regex.files).toEqual([
            {
                path: repos.path('demo', 'src/api.ts'),
                matchCount: 3,
                omittedMatches: 2,
                snippet: '3:export function fetchUser() {}',
            },
        ]);
        const args = ripgrepArgs();

        expect(args).not.toContain('--fixed-strings');
        const regexArgs = expect.arrayContaining([
            '--case-sensitive',
            '-e',
            'fetchUsers?\\(\\)',
        ]);

        expect(args).toEqual(regexArgs);
    });

    it('searches a folder outside any git repository at a normalized path', async () => {
        const plain = repos.path('plain');
        const sub = repos.path('plain/sub');

        await mkdir(sub, { recursive: true });
        fakeRunProcess.nextExits({
            stdout: ripgrepJson([
                {
                    path: 'sub/notes.txt',
                    line: 1,
                    text: 'fetchUser later',
                },
            ]),
        });

        const result = await searchTool(repos.config, {
            folder: `${repos.path('plain', 'sub/..')}/`,
            queries: ['fetchUser'],
        });

        expect(result.folder).toBe(plain);
        expect(runProcess.mock.calls[0]?.[2]).toMatchObject({ cwd: plain });
        const mappedItems = result.files.map((file) => file.path);

        expect(mappedItems).toEqual([repos.path('plain', 'sub/notes.txt')]);
    });

    it('reports a missing folder as not found and a relative folder as an argument error', async () => {
        const searchToolResult2 = searchTool(repos.config, {
            folder: repos.path('demo', 'missing'),
            queries: ['fetchUser'],
        });

        await expect(searchToolResult2).rejects.toMatchObject({
            code: 'not_found',
            message: `Folder "${repos.path('demo', 'missing')}" does not exist`,
        });
        const searchToolResult = searchTool(repos.config, {
            folder: 'demo',
            queries: ['fetchUser'],
        });

        await expect(searchToolResult).rejects.toMatchObject({ code: 'invalid_arguments' });
        expect(runProcess).not.toHaveBeenCalled();
    });

    it('reports a ripgrep error without results, such as a bad regular expression, as an argument error', async () => {
        fakeRunProcess.nextExits({
            exitCode: 2,
            stderr: 'regex parse error: unclosed group\n',
        });

        const searchToolResult = searchTool(repos.config, {
            folder: repos.path('demo'),
            queries: ['('],
            regex: true,
        });

        await expect(searchToolResult).rejects.toMatchObject({
            code: 'invalid_arguments',
            message: 'ripgrep failed: regex parse error: unclosed group',
        });
    });

    it('returns partial results with ripgrep errors as warnings, and marks cut output as truncated', async () => {
        fakeRunProcess.nextExits({
            exitCode: 2,
            stdout: `${ripgrepJson([
                {
                    path: 'src/api.ts',
                    line: 1,
                    text: 'export function fetchUser() {}',
                },
            ])}\n{"type":"match","data":{"pa`,
            stderr: 'rg: ./secret: Permission denied\n',
            outputTruncated: true,
        });

        const result = await searchTool(repos.config, {
            folder: repos.path('demo'),
            queries: ['fetchUser'],
        });

        expect(result).toMatchObject({
            matchedFiles: 1,
            truncated: true,
            warnings: 'rg: ./secret: Permission denied',
        });
    });
});
