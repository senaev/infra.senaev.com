import {
    chmod, mkdtemp, readdir, readFile, rm, stat, writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
    afterEach, beforeEach, describe, expect, test,
} from 'vitest';

import { isAlreadyExistsError } from '../../Error/isAlreadyExistsError/isAlreadyExistsError';

import {
    copyFileAtomically, createFileIfNotExists, replaceFileAtomically,
} from './atomicFileWrite';

let folder: string;

beforeEach(async () => {
    const tmpdirResult = tmpdir();
    const joined = join(tmpdirResult, 'atomic-file-write-');

    folder = await mkdtemp(joined);
});

afterEach(async () => {
    await rm(folder, {
        recursive: true,
        force: true,
    });
});

describe('copyFileAtomically', () => {
    test('copies the source permissions and replaces the destination', async () => {
        const source = join(folder, 'source');
        const target = join(folder, 'target');

        await writeFile(source, 'new', { mode: 0o600 });
        await writeFile(target, 'old', { mode: 0o755 });
        await copyFileAtomically(source, target);
        const contents = await readFile(target, 'utf8');

        expect(contents).toBe('new');
        expect((await stat(target)).mode & 0o777).toBe(0o600);
    });
});

describe('replaceFileAtomically', () => {
    test('replaces the content and leaves no temporary file', async () => {
        const path = join(folder, 'note.md');

        await writeFile(path, 'old');
        await replaceFileAtomically({
            absolutePath: path,
            content: 'new',
            signal: undefined,
        });

        const contents = await readFile(path, 'utf8');

        expect(contents).toBe('new');
        const entries = await readdir(folder);

        expect(entries).toEqual(['note.md']);
    });

    test('keeps the permission bits, so a script stays executable', async () => {
        const path = join(folder, 'run.sh');

        // The umask of the runner trims the requested mode, so compare with the actual one.
        await writeFile(path, 'old', { mode: 0o755 });
        const before = (await stat(path)).mode & 0o777;

        expect(before & 0o100).toBe(0o100);

        await replaceFileAtomically({
            absolutePath: path,
            content: 'new',
            signal: undefined,
        });

        expect((await stat(path)).mode & 0o777).toBe(before);
    });

    test('uses the requested permissions instead of the existing file mode', async () => {
        const path = join(folder, 'auth.json');

        await writeFile(path, 'old');
        await chmod(path, 0o644);
        await replaceFileAtomically({
            absolutePath: path,
            content: 'new',
            mode: 0o600,
            signal: undefined,
        });

        const contents = await readFile(path, 'utf8');

        expect(contents).toBe('new');
        expect((await stat(path)).mode & 0o777).toBe(0o600);
    });
});

describe('createFileIfNotExists', () => {
    test('creates a new file and leaves no temporary file', async () => {
        const path = join(folder, 'note.md');

        await createFileIfNotExists({
            absolutePath: path,
            content: 'content',
            signal: undefined,
        });

        const contents = await readFile(path, 'utf8');

        expect(contents).toBe('content');
        const entries = await readdir(folder);

        expect(entries).toEqual(['note.md']);
    });

    test('fails with EEXIST and keeps an existing file unchanged', async () => {
        const path = join(folder, 'note.md');

        await writeFile(path, 'existing');

        const created = createFileIfNotExists({
            absolutePath: path,
            content: 'new',
            signal: undefined,
        });
        const error: unknown = await created.catch((caught: unknown) => caught);

        const isAlreadyExistsErrorResult = isAlreadyExistsError(error);

        expect(isAlreadyExistsErrorResult).toBe(true);
        const contents = await readFile(path, 'utf8');

        expect(contents).toBe('existing');
        const entries = await readdir(folder);

        expect(entries).toEqual(['note.md']);
    });
});
