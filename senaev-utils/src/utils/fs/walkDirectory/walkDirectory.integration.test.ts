import {
    mkdir, mkdtemp, rm, symlink, writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
    afterEach, beforeEach, describe, expect, test,
} from 'vitest';

import { createCommandExecution } from '../../../commands/CommandExecution';

import { walkDirectory } from './walkDirectory';

let root: string;

beforeEach(async () => {
    const tempDirectory = tmpdir();
    const tempPrefix = join(tempDirectory, 'walk-directory-');

    root = await mkdtemp(tempPrefix);
    const nestedDirectory = join(root, 'a/b');

    await mkdir(nestedDirectory, { recursive: true });
    const skippedDirectory = join(root, 'skip');

    await mkdir(skippedDirectory);
    const topFile = join(root, 'top.md');

    await writeFile(topFile, '');
    const nestedMarkdownFile = join(root, 'a/one.md');

    await writeFile(nestedMarkdownFile, '');
    const nestedTextFile = join(nestedDirectory, 'two.txt');

    await writeFile(nestedTextFile, '');
    const skippedFile = join(skippedDirectory, 'hidden.md');

    await writeFile(skippedFile, '');
    const firstDirectory = join(root, 'a');
    const directoryLink = join(root, 'link-to-a');

    await symlink(firstDirectory, directoryLink);
    const fileLink = join(root, 'link.md');

    await symlink(topFile, fileLink);
});

afterEach(async () => {
    await rm(root, {
        recursive: true,
        force: true,
    });
});

describe('walkDirectory', () => {
    test('returns every file and folder at any depth as root-relative paths, and never follows symlinks', async () => {
        const commandExecution = createCommandExecution();
        const {
            files, folders, errors,
        } = await walkDirectory(root, '', {}, commandExecution);

        const sortedItems = files.sort();
        const sortedFolders = folders.sort();

        expect(sortedFolders).toEqual([
            'a',
            'a/b',
            'skip',
        ]);

        expect(sortedItems).toEqual([
            'a/b/two.txt',
            'a/one.md',
            'skip/hidden.md',
            'top.md',
        ]);
        expect(errors).toEqual([]);
    });

    test('applies the folder and file filters, and can start below the root', async () => {
        const commandExecution2 = createCommandExecution();
        const filtered = await walkDirectory(root, '', {
            includeFolder: (path) => path !== 'skip',
            includeFile: (path) => path.endsWith('.md'),
        }, commandExecution2);
        const commandExecution = createCommandExecution();
        const below = await walkDirectory(root, 'a', {}, commandExecution);

        const sortedItems = filtered.files.sort();

        expect(sortedItems).toEqual([
            'a/one.md',
            'top.md',
        ]);
        const sortedItems2 = below.files.sort();

        expect(sortedItems2).toEqual([
            'a/b/two.txt',
            'a/one.md',
        ]);
    });

    test('reports a folder that cannot be read and goes on', async () => {
        const commandExecution = createCommandExecution();
        const { files, errors } = await walkDirectory(root, 'missing', {}, commandExecution);

        expect(files).toEqual([]);
        const mappedItems = errors.map((error) => error.path);

        expect(mappedItems).toEqual(['missing']);
    });
});
