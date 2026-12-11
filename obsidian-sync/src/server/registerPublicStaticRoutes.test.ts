import {
    mkdirSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import {
    beforeAll, describe, expect, it, vi,
} from 'vitest';

import { PUBLIC_STATIC_DIR } from '../vaultPaths';

import { registerPublicStaticRoutes } from './registerPublicStaticRoutes';

type StaticOptions = {
    root: string;
    prefix: string;
    index: string[];
    list: boolean;
    dotfiles: string;
    allowedPath: (pathName: string) => boolean;
};

const vault = dirname(PUBLIC_STATIC_DIR);
let options: StaticOptions;

/** Writes a file at this path of the vault. */
function writeFile(name: string, content: string) {
    const path = join(vault, name);
    const folder = dirname(path);

    mkdirSync(folder, { recursive: true });
    writeFileSync(path, content);
}

/** Creates a folder at this path of the public-static folder. */
function createFolder(name: string) {
    const path = join(PUBLIC_STATIC_DIR, name);

    mkdirSync(path, { recursive: true });
}

/** Creates a link at this path of the public-static folder to a path of the vault. */
function link(name: string, target: string) {
    const path = join(PUBLIC_STATIC_DIR, name);
    const targetPath = join(vault, target);

    symlinkSync(targetPath, path);
}

beforeAll(() => {
    writeFile('public-static/page.html', 'public page');
    writeFile('public-static-private/secret.txt', 'private secret');
    writeFile('note.md', 'private note');
    createFolder('folder');
    createFolder('private-index');
    createFolder('no-index');
    link('sibling.txt', 'public-static-private/secret.txt');
    link('note.txt', 'note.md');
    link('folder/inside.html', 'public-static/page.html');
    link('folder/index.html', 'public-static/page.html');
    link('private-index/index.html', 'note.md');

    const register = vi.fn();

    registerPublicStaticRoutes({ register });
    options = register.mock.calls[0]?.[1] as StaticOptions;
});

describe('public static routes', () => {
    it('serves the public-static folder without listings or dotfiles', () => {
        expect(options).toMatchObject({
            root: PUBLIC_STATIC_DIR,
            prefix: '/public-static/',
            index: ['index.html'],
            list: false,
            dotfiles: 'deny',
        });
    });

    it.each([
        '/page.html',
        '/folder/inside.html',
        '/folder',
        '/folder/',
    ])('allows %s, which stays inside the root', (path) => {
        const allowed = options.allowedPath(path);

        expect(allowed).toBe(true);
    });

    it.each([
        '/sibling.txt',
        '/note.txt',
        '/private-index',
        '/private-index/',
        '/private-index/index.html',
        '/no-index',
        '/missing.html',
    ])('refuses %s, which escapes the root or does not exist', (path) => {
        const allowed = options.allowedPath(path);

        expect(allowed).toBe(false);
    });
});
