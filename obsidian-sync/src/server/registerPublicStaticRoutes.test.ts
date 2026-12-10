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

function writeFile(path: string, content: string) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
}

beforeAll(() => {
    writeFile(join(PUBLIC_STATIC_DIR, 'page.html'), 'public page');
    writeFile(join(vault, 'public-static-private', 'secret.txt'), 'private secret');
    writeFile(join(vault, 'note.md'), 'private note');
    mkdirSync(join(PUBLIC_STATIC_DIR, 'folder'), { recursive: true });
    mkdirSync(join(PUBLIC_STATIC_DIR, 'private-index'), { recursive: true });
    mkdirSync(join(PUBLIC_STATIC_DIR, 'no-index'), { recursive: true });
    symlinkSync(join(vault, 'public-static-private', 'secret.txt'), join(PUBLIC_STATIC_DIR, 'sibling.txt'));
    symlinkSync(join(vault, 'note.md'), join(PUBLIC_STATIC_DIR, 'note.txt'));
    symlinkSync(join(PUBLIC_STATIC_DIR, 'page.html'), join(PUBLIC_STATIC_DIR, 'folder', 'inside.html'));
    symlinkSync(join(PUBLIC_STATIC_DIR, 'page.html'), join(PUBLIC_STATIC_DIR, 'folder', 'index.html'));
    symlinkSync(join(vault, 'note.md'), join(PUBLIC_STATIC_DIR, 'private-index', 'index.html'));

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
        expect(options.allowedPath(path)).toBe(true);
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
        expect(options.allowedPath(path)).toBe(false);
    });
});
