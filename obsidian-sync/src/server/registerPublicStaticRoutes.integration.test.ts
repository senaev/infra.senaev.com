import {
    mkdirSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import {
    afterAll, beforeAll, describe, expect, it, vi,
} from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';

import { PUBLIC_STATIC_DIR } from '../vaultPaths';
import { logger } from '../logger';

import { registerPublicStaticRoutes } from './registerPublicStaticRoutes';

vi.mock('../vaultPaths', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const mkdtempSyncResult = fs.mkdtempSync(`${os.tmpdir()}/public-static-test-`);
    const vault = fs.realpathSync(mkdtempSyncResult);

    return { PUBLIC_STATIC_DIR: `${vault}/public-static` };
});

const paths = {
    vault: dirname(PUBLIC_STATIC_DIR),
    publicStatic: PUBLIC_STATIC_DIR,
};

let server: FastifyInstance;

beforeAll(async () => {
    const folderPath = join(paths.publicStatic, 'folder');

    mkdirSync(folderPath, { recursive: true });
    const pagePath = join(paths.publicStatic, 'page.html');

    writeFileSync(pagePath, 'public page');
    const publicStaticPrivatePath = join(paths.vault, 'public-static-private');

    mkdirSync(publicStaticPrivatePath);
    const secretPath = join(paths.vault, 'public-static-private', 'secret.txt');

    writeFileSync(secretPath, 'private secret');
    const notePath = join(paths.vault, 'note.md');

    writeFileSync(notePath, 'private note');
    const secretPath2 = join(paths.vault, 'public-static-private', 'secret.txt');
    const siblingPath = join(paths.publicStatic, 'sibling.txt');

    symlinkSync(secretPath2, siblingPath);
    const notePath2 = join(paths.vault, 'note.md');
    const notePath3 = join(paths.publicStatic, 'note.txt');

    symlinkSync(notePath2, notePath3);
    const pagePath2 = join(paths.publicStatic, 'page.html');
    const insidePath = join(paths.publicStatic, 'folder', 'inside.html');

    symlinkSync(pagePath2, insidePath);

    const privateIndexPath = join(paths.publicStatic, 'private-index');

    mkdirSync(privateIndexPath);
    const notePath4 = join(paths.vault, 'note.md');
    const indexPath = join(paths.publicStatic, 'private-index', 'index.html');

    symlinkSync(notePath4, indexPath);
    const pagePath3 = join(paths.publicStatic, 'page.html');
    const indexPath2 = join(paths.publicStatic, 'folder', 'index.html');

    symlinkSync(pagePath3, indexPath2);

    server = Fastify({
        loggerInstance: logger,
    });
    registerPublicStaticRoutes(server);
    await server.ready();
});

afterAll(async () => {
    await server.close();
    rmSync(paths.vault, {
        recursive: true,
        force: true,
    });
});

function get(path: string) {
    return server.inject({
        method: 'GET',
        url: `/public-static/${path}`,
    });
}

describe('public static routes', () => {
    it('serves a file under the root, also through a symlink that stays inside it', async () => {
        expect((await get('page.html')).body).toBe('public page');
        expect((await get('folder/inside.html')).body).toBe('public page');
    });

    it.each([
        'sibling.txt',
        'note.txt',
    ])('refuses the symlink %s that points out of the root', async (path) => {
        const response = await get(path);

        expect(response.statusCode).not.toBe(200);
        expect(response.body).not.toContain('private');
    });
});

it.each([
    'private-index',
    'private-index/',
    'private-index/index.html',
])('blocks an escaped index through %s', async (path) => {
    const response = await get(path);

    expect(response.statusCode).toBe(404);
    expect(response.body).not.toContain('private note');
});

it.each([
    'folder',
    'folder/',
])('serves a safe index through %s', async (path) => {
    expect((await get(path)).body).toBe('public page');
});
