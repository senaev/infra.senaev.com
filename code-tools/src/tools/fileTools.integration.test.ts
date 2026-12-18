import {
    lstat, mkdir, readFile, stat, symlink, writeFile,
} from 'node:fs/promises';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { processResult } from '../process/test-utils/processResult.test-util';

import { createTestRepositories, type TestRepositories } from './createTestRepositories.test-util';
import { listTool } from './listTool';
import { patchTool } from './patchTool';
import { readTool } from './readTool';
import { sliceLines } from './readCommand';
import { writeTool } from './writeTool';

const { runProcess } = vi.hoisted(() => {
    return { runProcess: vi.fn() };
});

vi.mock('../process/runProcess', () => {
    return { runProcess };
});

/** What `rg --files --null` prints for these files: ripgrep chooses them, the tool types and sizes them. */
/** The next ripgrep call lists these files. */
function ripgrepFindsOnce(...files: string[]) {
    const stdout = files.map((file) => `${file}\0`).join('');
    const result = processResult({ stdout });

    runProcess.mockResolvedValueOnce(result);
}

let repos: TestRepositories;

beforeEach(async () => {
    repos = await createTestRepositories({
        demo: {
            '.gitignore': 'dist/\n',
            '.github/workflows/ci.yml': 'on: push\n',
            'README.md': '# Demo\n',
            'src/a.ts': 'export const a = 1;\nexport const b = 2;\n',
            'src/lib/c.ts': 'export const c = 3;\n',
            'dist/a.js': 'built\n',
        },
    });
});

afterEach(async () => {
    await repos.remove();
    runProcess.mockReset();
});

function demo(path = ''): string {
    return repos.path('demo', path);
}

async function readHash(path: string): Promise<string> {
    const demoResult = demo(path);
    const contents = await readFile(demoResult, 'utf8');

    return hashContent(contents);
}

/** A folder with files that is not in a git repository. */
async function createPlainFolder(): Promise<string> {
    const folder = repos.path('plain');

    const pathResult3 = repos.path('plain', 'sub');

    await mkdir(pathResult3, { recursive: true });
    const pathResult2 = repos.path('plain', '.hidden');

    await writeFile(pathResult2, 'hidden\n');
    const pathResult = repos.path('plain', 'note.txt');

    await writeFile(pathResult, 'note\n');
    const pathResult4 = repos.path('plain', 'sub/deep.txt');

    await writeFile(pathResult4, 'deep\n');

    return folder;
}

describe('listTool', () => {
    it('lists one level with absolute paths, folders first, with ignored entries and without .git', async () => {
        const result = await listTool(repos.config, { folder: demo() });

        const demoResult = demo();

        expect(result.folder).toBe(demoResult);
        const mappedItems = result.entries.map((entry) => entry.path);

        expect(mappedItems).toEqual([
            demo('.github'),
            demo('dist'),
            demo('src'),
            demo('.gitignore'),
            demo('README.md'),
        ]);
    });

    it('lists an empty folder and types symbolic links by their target at one level', async () => {
        const demoResult = demo('empty');

        await mkdir(demoResult);
        const demoResult3 = demo('linked-folder');

        await symlink('src', demoResult3);
        const demoResult4 = demo('linked-file');

        await symlink('README.md', demoResult4);
        const demoResult2 = demo('dangling');

        await symlink('missing', demoResult2);

        const result = await listTool(repos.config, { folder: demo() });

        expect(result.entries).toEqual([
            {
                path: demo('.github'),
                type: 'folder',
            },
            {
                path: demo('dist'),
                type: 'folder',
            },
            {
                path: demo('empty'),
                type: 'folder',
            },
            {
                path: demo('linked-folder'),
                type: 'folder',
            },
            {
                path: demo('src'),
                type: 'folder',
            },
            {
                path: demo('.gitignore'),
                type: 'file',
                size: 6,
            },
            {
                path: demo('README.md'),
                type: 'file',
                size: 7,
            },
            {
                path: demo('dangling'),
                type: 'file',
            },
            {
                path: demo('linked-file'),
                type: 'file',
                size: 7,
            },
        ]);
    });

    it('lists the files that ripgrep finds at any depth with "recursive" or "glob"', async () => {
        const demoResult = demo('src/new.ts');

        await writeFile(demoResult, '');
        ripgrepFindsOnce('new.ts', 'lib/c.ts', 'a.ts');
        ripgrepFindsOnce('README.md', 'src/a.ts', 'src/lib/c.ts', 'src/new.ts');

        const recursive = await listTool(repos.config, {
            folder: demo('src'),
            recursive: true,
        });
        const globbed = await listTool(repos.config, {
            folder: demo(),
            glob: 'c.ts',
        });

        const src = demo('src');
        const root = demo();
        const inSrc = expect.objectContaining({ cwd: src });
        const inRoot = expect.objectContaining({ cwd: root });
        const anyArgs = expect.any(Array);

        expect(runProcess).toHaveBeenNthCalledWith(1, 'rg', [
            '--files',
            '--null',
            '--no-config',
            '--hidden',
            '--glob',
            '!.git',
        ], inSrc);
        expect(runProcess).toHaveBeenNthCalledWith(2, 'rg', anyArgs, inRoot);

        expect(recursive.entries).toEqual([
            {
                path: demo('src/a.ts'),
                type: 'file',
                size: 40,
            },
            {
                path: demo('src/lib/c.ts'),
                type: 'file',
                size: 20,
            },
            {
                path: demo('src/new.ts'),
                type: 'file',
                size: 0,
            },
        ]);
        const mappedItems = globbed.entries.map((entry) => entry.path);

        expect(mappedItems).toEqual([demo('src/lib/c.ts')]);
    });

    it('pages the entries', async () => {
        ripgrepFindsOnce('.github/workflows/ci.yml', '.gitignore', 'README.md', 'src/a.ts', 'src/lib/c.ts');
        const result = await listTool(repos.config, {
            folder: demo(),
            recursive: true,
            limit: 2,
            offset: 1,
        });

        expect(result).toMatchObject({
            total: 5,
            nextOffset: 3,
        });
        const mappedItems = result.entries.map((entry) => entry.path);

        expect(mappedItems).toEqual([
            demo('.gitignore'),
            demo('README.md'),
        ]);
    });

    it('lists a folder outside any git repository, dotfiles included', async () => {
        const folder = await createPlainFolder();

        ripgrepFindsOnce('note.txt', 'sub/deep.txt', '.hidden');
        const result = await listTool(repos.config, {
            folder,
            recursive: true,
        });

        const mappedItems = result.entries.map((entry) => entry.path);

        expect(mappedItems).toEqual([
            repos.path('plain', '.hidden'),
            repos.path('plain', 'note.txt'),
            repos.path('plain', 'sub/deep.txt'),
        ]);
    });

    it('normalizes the folder path', async () => {
        const result = await listTool(repos.config, { folder: `${demo('src/lib/../..')}/` });

        const demoResult = demo();

        expect(result.folder).toBe(demoResult);
        const mappedItems = result.entries.map((entry) => entry.path);
        const demoResult2 = demo('README.md');

        expect(mappedItems).toContain(demoResult2);
    });

    it('returns no entries for an empty folder', async () => {
        const pathResult = repos.path('empty');

        await mkdir(pathResult);

        const listToolResult = await listTool(repos.config, { folder: repos.path('empty') });

        expect(listToolResult).toEqual({
            folder: repos.path('empty'),
            total: 0,
            entries: [],
            nextOffset: null,
        });
    });

    it('rejects a missing folder and a relative folder', async () => {
        const listToolResult = listTool(repos.config, { folder: demo('missing') });

        await expect(listToolResult).rejects.toMatchObject({ code: 'not_found' });
        const listToolResult2 = listTool(repos.config, { folder: 'demo/src' });

        await expect(listToolResult2).rejects.toMatchObject({ code: 'invalid_arguments' });
    });
});

describe('sliceLines', () => {
    const content = 'one\ntwo\nthree\n';

    it('returns whole lines from a start line', () => {
        const sliceLinesResult = sliceLines(content, {
            startLine: 2,
            lineCount: 1,
        }, 100);

        expect(sliceLinesResult).toEqual({
            totalLines: 3,
            startLine: 2,
            endLine: 2,
            content: 'two\n',
            truncated: false,
            nextStartLine: 3,
        });
    });

    it('stops before a line that does not fit and rejects an unpageable line', () => {
        const sliceLinesResult = sliceLines(content, {
            startLine: 1,
            lineCount: 10,
        }, 9);

        expect(sliceLinesResult).toMatchObject({
            content: 'one\ntwo\n',
            endLine: 2,
            nextStartLine: 3,
        });
        expect(() => sliceLines(content, {
            startLine: 3,
            lineCount: 10,
        }, 2)).toThrow('use head, tail or sed');
    });

    it('reads an empty file and a file without a final newline', () => {
        const sliceLinesResult2 = sliceLines('', {
            startLine: 1,
            lineCount: 10,
        }, 100);

        expect(sliceLinesResult2).toMatchObject({
            totalLines: 0,
            content: '',
            truncated: false,
        });
        const sliceLinesResult = sliceLines('a\nb', {
            startLine: 2,
            lineCount: 10,
        }, 100);

        expect(sliceLinesResult).toMatchObject({
            totalLines: 2,
            content: 'b',
        });
    });
});

describe('readTool', () => {
    it('rejects overlong lines without pretending their suffix was paginated', async () => {
        for (const text of [
            'x'.repeat(40000),
            `${'x'.repeat(40000)}\nEND\n`,
        ]) {
            const demoResult = demo('long.txt');

            await writeFile(demoResult, text);
            const tool = readTool(repos.config, { paths: [demo('long.txt')] });

            await expect(tool)
                .rejects.toMatchObject({
                    code: 'command_failed',
                    message: expect.stringContaining('use head, tail or sed'),
                });
        }
    });

    it('defers a whole file when only the aggregate response budget is too small', async () => {
        const first = `${'a'.repeat(29999)}\n`;
        const second = `${'b'.repeat(24999)}\n`;

        const demoResult = demo('first.txt');

        await writeFile(demoResult, first);
        const demoResult2 = demo('second.txt');

        await writeFile(demoResult2, second);
        const page = await readTool(repos.config, {
            paths: [
                demo('first.txt'),
                demo('second.txt'),
            ],
        });

        const mappedItems = page.files.map((file) => file.content);

        expect(mappedItems).toEqual([first]);
        expect(page.remainingPaths).toEqual([demo('second.txt')]);
        const next = await readTool(repos.config, { paths: page.remainingPaths });

        expect(next.files[0]?.content).toBe(second);
        const hashContentResult = hashContent(second);

        expect(next.files[0]?.hash).toBe(hashContentResult);
    });

    it('reads files with their hash, and reports a bad path without failing the others', async () => {
        const result = await readTool(repos.config, {
            paths: [
                demo('src/a.ts'),
                demo('missing.ts'),
                'README.md',
                demo('README.md'),
            ],
        });

        const mappedItems = result.files.map((file) => [
            file.path,
            file.content,
        ]);

        expect(mappedItems).toEqual([
            [
                demo('src/a.ts'),
                'export const a = 1;\nexport const b = 2;\n',
            ],
            [
                demo('README.md'),
                '# Demo\n',
            ],
        ]);
        const hash = await readHash('src/a.ts');

        expect(result.files[0]?.hash).toBe(hash);
        expect(result.errors).toEqual([
            {
                path: demo('missing.ts'),
                code: 'not_found',
                message: `File "${demo('missing.ts')}" does not exist`,
            },
            {
                path: 'README.md',
                code: 'invalid_arguments',
                message: expect.stringContaining('must be an absolute path'),
            },
        ]);
    });

    it('reads a file outside any git repository and returns its normalized path', async () => {
        await createPlainFolder();

        const result = await readTool(repos.config, { paths: [repos.path('plain', 'sub/../note.txt')] });

        const mappedItems = result.files.map((file) => [
            file.path,
            file.content,
        ]);

        expect(mappedItems).toEqual([
            [
                repos.path('plain', 'note.txt'),
                'note\n',
            ],
        ]);
    });

    it('rejects a relative path and refuses to read a binary file', async () => {
        const demoResult = demo('image.bin');
        const fromResult = Buffer.from([
            1,
            0,
            2,
        ]);

        await writeFile(demoResult, fromResult);

        const tool = readTool(repos.config, { paths: ['src/a.ts'] });

        await expect(tool).rejects.toMatchObject({ code: 'invalid_arguments' });
        const tool2 = readTool(repos.config, { paths: [demo('image.bin')] });

        await expect(tool2).rejects.toMatchObject({ code: 'binary_file' });
    });
});

describe('writeTool', () => {
    it('creates a file with missing folders, and refuses to overwrite it without a hash', async () => {
        const created = await writeTool(repos.config, {
            path: demo('src/new/d.ts'),
            content: 'export const d = 4;\n',
        });

        expect(created).toMatchObject({
            path: demo('src/new/d.ts'),
            created: true,
            hash: hashContent('export const d = 4;\n'),
        });
        expect(created.diff).toContain(`+++ b${demo('src/new/d.ts')}\n`);
        expect(created.diff).toContain('+export const d = 4;');
        const writeToolResult = writeTool(repos.config, {
            path: demo('src/new/d.ts'),
            content: 'x',
        });

        await expect(writeToolResult).rejects.toMatchObject({ code: 'already_exists' });
    });

    it('replaces a file with the right hash, keeps its mode, and refuses a stale hash', async () => {
        // The umask of the runner trims the requested mode, so compare with the actual one.
        const demoResult3 = demo('run.sh');

        await writeFile(demoResult3, 'echo 1\n', { mode: 0o755 });
        const demoResult = demo('run.sh');
        const modeBefore = (await stat(demoResult)).mode & 0o777;

        expect(modeBefore & 0o100).toBe(0o100);

        const hash = await readHash('run.sh');
        const replaced = await writeTool(repos.config, {
            path: demo('run.sh'),
            content: 'echo 2\n',
            expectedHash: hash,
        });

        expect(replaced).toMatchObject({
            created: false,
            changed: true,
        });
        const demoResult2 = demo('run.sh');

        expect((await stat(demoResult2)).mode & 0o777).toBe(modeBefore);
        const writeToolResult = writeTool(repos.config, {
            path: demo('run.sh'),
            content: 'echo 3\n',
            expectedHash: hash,
        });

        await expect(writeToolResult).rejects.toMatchObject({ code: 'conflict' });
    });

    it('writes outside any git repository at a normalized path, and rejects a relative path', async () => {
        const written = await writeTool(repos.config, {
            path: repos.path('plain', 'x/../new.txt'),
            content: 'plain\n',
        });

        const pathResult = repos.path('plain', 'new.txt');

        expect(written.path).toBe(pathResult);
        const pathResult2 = repos.path('plain', 'new.txt');
        const contents = await readFile(pathResult2, 'utf8');

        expect(contents).toBe('plain\n');
        const writeToolResult = writeTool(repos.config, {
            path: 'plain/other.txt',
            content: 'x',
        });

        await expect(writeToolResult).rejects.toMatchObject({ code: 'invalid_arguments' });
    });

    it('replaces the target of a symbolic link and keeps the link', async () => {
        const demoResult = demo('CLAUDE.md');

        await symlink('AGENTS.md', demoResult);
        const demoResult2 = demo('AGENTS.md');

        await writeFile(demoResult2, 'rules\n');
        const changedPaths: string[] = [];

        const writeArgs = {
            path: demo('CLAUDE.md'),
            content: 'new rules\n',
            expectedHash: hashContent('rules\n'),
        };
        const execution = createCommandExecution({ updateChangedFilesList: (path) => changedPaths.push(path) });
        const written = await writeTool(repos.config, writeArgs, execution);

        expect(written).toMatchObject({
            path: demo('CLAUDE.md'),
            changed: true,
        });
        expect(written.diff).toContain(`+++ b${demo('CLAUDE.md')}\n`);
        const demoResult4 = demo('AGENTS.md');
        const contents = await readFile(demoResult4, 'utf8');

        expect(contents).toBe('new rules\n');
        const demoResult3 = demo('CLAUDE.md');
        const isSymbolicLinkResult = (await lstat(demoResult3)).isSymbolicLink();

        expect(isSymbolicLinkResult).toBe(true);
        expect(changedPaths).toEqual([demo('AGENTS.md')]);
    });

    it('rejects a new file at the path of a folder', async () => {
        const writeToolResult = writeTool(repos.config, {
            path: demo('src'),
            content: 'x',
        });

        await expect(writeToolResult).rejects.toMatchObject({
            code: 'invalid_arguments',
            message: expect.stringContaining('is a folder'),
        });
    });

    it('rejects a new file at "/"', async () => {
        const writeToolResult = writeTool(repos.config, {
            path: '/',
            content: 'x',
        });

        await expect(writeToolResult).rejects.toMatchObject({
            code: 'invalid_arguments',
            message: expect.stringContaining('is a folder'),
        });
    });

    it('fails when a parent of the new file is a regular file', async () => {
        const changedPaths: string[] = [];

        const writeArgs = {
            path: demo('README.md/x.txt'),
            content: 'x',
        };
        const execution = createCommandExecution({ updateChangedFilesList: (path) => changedPaths.push(path) });
        const write = writeTool(repos.config, writeArgs, execution);

        await expect(write).rejects.toMatchObject({ code: 'command_failed' });
        expect(changedPaths).toEqual([]);
        const demoResult = demo('README.md');
        const contents = await readFile(demoResult, 'utf8');

        expect(contents).toBe('# Demo\n');
    });

    it('reports the first folder that it created as changed', async () => {
        const changedPaths: string[] = [];

        const writeArgs = {
            path: repos.path('plain', 'deep/new.txt'),
            content: 'x',
        };
        const execution = createCommandExecution({ updateChangedFilesList: (path) => changedPaths.push(path) });

        await writeTool(repos.config, writeArgs, execution);

        expect(changedPaths).toEqual([
            repos.path('plain'),
            repos.path('plain', 'deep/new.txt'),
        ]);
    });
});

describe('patchTool', () => {
    it('replaces text and returns a hash that the next patch can use', async () => {
        const first = await patchTool(repos.config, {
            path: demo('src/a.ts'),
            expectedHash: await readHash('src/a.ts'),
            operations: [
                {
                    find: 'a = 1',
                    replace: 'a = 10',
                },
            ],
        });
        const second = await patchTool(repos.config, {
            path: demo('src/a.ts'),
            expectedHash: first.hash,
            operations: [
                {
                    find: 'b = 2',
                    replace: 'b = 20',
                },
            ],
        });

        const demoResult = demo('src/a.ts');

        expect(first.path).toBe(demoResult);
        expect(first.diff).toContain(`--- a${demo('src/a.ts')}\n+++ b${demo('src/a.ts')}\n`);
        expect(first.diff).toContain('-export const a = 1;\n+export const a = 10;');
        expect(second.changed).toBe(true);
        const demoResult2 = demo('src/a.ts');
        const contents = await readFile(demoResult2, 'utf8');

        expect(contents).toBe('export const a = 10;\nexport const b = 20;\n');
    });

    it('patches the target of a symbolic link and keeps the link', async () => {
        const demoResult = demo('CLAUDE.md');

        await symlink('AGENTS.md', demoResult);
        const demoResult2 = demo('AGENTS.md');

        await writeFile(demoResult2, 'rules\n');
        const changedPaths: string[] = [];

        const patchArgs = {
            path: demo('CLAUDE.md'),
            expectedHash: hashContent('rules\n'),
            operations: [
                {
                    find: 'rules',
                    replace: 'new rules',
                },
            ],
        };
        const execution = createCommandExecution({ updateChangedFilesList: (path) => changedPaths.push(path) });
        const patched = await patchTool(repos.config, patchArgs, execution);

        expect(patched).toMatchObject({
            path: demo('CLAUDE.md'),
            changed: true,
        });
        const demoResult4 = demo('AGENTS.md');
        const contents = await readFile(demoResult4, 'utf8');

        expect(contents).toBe('new rules\n');
        const demoResult3 = demo('CLAUDE.md');
        const isSymbolicLinkResult = (await lstat(demoResult3)).isSymbolicLink();

        expect(isSymbolicLinkResult).toBe(true);
        expect(changedPaths).toEqual([demo('AGENTS.md')]);
    });

    it('writes nothing when one operation fails, and names the lines of an ambiguous text', async () => {
        const call = patchTool(repos.config, {
            path: demo('src/a.ts'),
            expectedHash: await readHash('src/a.ts'),
            operations: [
                {
                    find: 'a = 1',
                    replace: 'a = 10',
                },
                {
                    find: 'export const',
                    replace: 'const',
                },
            ],
        });

        await expect(call).rejects.toMatchObject({
            code: 'ambiguous',
            details: {
                lines: [
                    1,
                    2,
                ],
            },
        });
        const demoResult = demo('src/a.ts');
        const contents = await readFile(demoResult, 'utf8');

        expect(contents).toBe('export const a = 1;\nexport const b = 2;\n');
    });

    it('rejects a relative path and a missing file', async () => {
        const operations = [
            {
                find: 'a',
                replace: 'b',
            },
        ];

        const patchToolResult2 = patchTool(repos.config, {
            path: 'src/a.ts',
            expectedHash: await readHash('src/a.ts'),
            operations,
        });

        await expect(patchToolResult2).rejects.toMatchObject({ code: 'invalid_arguments' });
        const patchToolResult = patchTool(repos.config, {
            path: demo('missing.ts'),
            expectedHash: await readHash('src/a.ts'),
            operations,
        });

        await expect(patchToolResult).rejects.toMatchObject({ code: 'not_found' });
    });
});
