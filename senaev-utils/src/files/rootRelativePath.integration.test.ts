import {
    mkdir, mkdtemp, rm, stat, symlink,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
    afterEach, beforeEach, describe, expect, it,
} from 'vitest';

import { createCommandExecution } from '../commands/CommandExecution';

import {
    assertNoSymlinkOnPath, normalizeRootRelativePath, prepareNewFilePath,
} from './rootRelativePath';

describe('normalizeRootRelativePath', () => {
    it('reads a leading slash as the root and drops "./" and trailing slashes', () => {
        const filePath = normalizeRootRelativePath('/src/a.ts');
        const folderPath = normalizeRootRelativePath('./src/');
        const rootPath = normalizeRootRelativePath('');

        expect(filePath).toBe('src/a.ts');
        expect(folderPath).toBe('src');
        expect(rootPath).toBe('');
    });

    it('keeps spaces at the start and the end of a name', () => {
        const path = normalizeRootRelativePath(' notes/a.md ');

        expect(path).toBe(' notes/a.md ');
    });

    it('shows the path in the error when it climbs out of the root or has a forbidden character', () => {
        expect(() => normalizeRootRelativePath('src/../../x')).toThrow('"src/../../x" points outside the root folder');
        expect(() => normalizeRootRelativePath('a\\b')).toThrow('"a\\b" contains a forbidden character');
    });
});

describe('file system checks', () => {
    let root: string;

    beforeEach(async () => {
        const tmpdirResult = tmpdir();
        const joined2 = join(tmpdirResult, 'root-relative-path-');

        root = await mkdtemp(joined2);
        const joined = join(root, 'src');

        await mkdir(joined);
    });

    afterEach(async () => {
        await rm(root, {
            recursive: true,
            force: true,
        });
    });

    it('returns the absolute path when there is no symlink on the way', async () => {
        const commandExecution = createCommandExecution();
        const assertNoSymlinkOnPathResult = assertNoSymlinkOnPath({
            root,
            relativePath: 'src',
            execution: commandExecution,
        });
        const joined = join(root, 'src');

        await expect(assertNoSymlinkOnPathResult).resolves.toBe(joined);
    });

    it('rejects a path through a symlink', async () => {
        const joined = join(root, 'src');
        const joined2 = join(root, 'link');

        await symlink(joined, joined2);

        const commandExecution = createCommandExecution();
        const assertNoSymlinkOnPathResult = assertNoSymlinkOnPath({
            root,
            relativePath: 'link',
            execution: commandExecution,
        });

        await expect(assertNoSymlinkOnPathResult).rejects.toMatchObject({ code: 'forbidden_path' });
    });

    it('creates the missing folders for a new file', async () => {
        const commandExecution = createCommandExecution();
        const prepareNewFilePathResult = prepareNewFilePath({
            root,
            relativePath: 'src/a/b/c.ts',
            execution: commandExecution,
        });
        const joined2 = join(root, 'src/a/b/c.ts');

        await expect(prepareNewFilePathResult).resolves.toBe(joined2);
        const joined = join(root, 'src/a/b');
        const isDirectoryResult = (await stat(joined)).isDirectory();

        expect(isDirectoryResult).toBe(true);
    });

    it('does not create folders below a symlinked folder', async () => {
        const joined = join(root, 'src');
        const joined2 = join(root, 'link');

        await symlink(joined, joined2);

        const commandExecution = createCommandExecution();
        const prepareNewFilePathResult = prepareNewFilePath({
            root,
            relativePath: 'link/new/c.ts',
            execution: commandExecution,
        });

        await expect(prepareNewFilePathResult).rejects.toMatchObject({ code: 'forbidden_path' });
    });
});
