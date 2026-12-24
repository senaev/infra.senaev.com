import Fastify, { type FastifyInstance } from 'fastify';
import {
    afterEach, describe, expect, it,
} from 'vitest';

import { logger } from '../logger';
import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';

import { registerPublicFileRoutes } from './registerPublicFileRoutes';

let vault: TestVault;
let server: FastifyInstance;

afterEach(async () => {
    await server.close();
    await vault.remove();
});

async function get(url: string, vaultFiles: Record<string, string | Uint8Array>) {
    vault = await createTestVault(vaultFiles);
    server = Fastify({ loggerInstance: logger });
    registerPublicFileRoutes(server, vault.config.files);

    return await server.inject({
        method: 'GET',
        url,
    });
}

describe('public file routes', () => {
    it.each([
        '/?note=Post',
        '/?note=Post.md',
        '/?note=../../Post',
    ])('serves a note from any public folder as markdown for %s', async (url) => {
        const response = await get(url, {
            'Post.md': 'private',
            'public/blog/Post.md': 'Привет',
        });

        expect(response.statusCode).toBe(200);
        expect(response.headers['content-type']).toBe('text/markdown; charset=utf-8');
        expect(response.body).toBe('Привет');
    });

    it('serves the bytes of a file with the type of its extension', async () => {
        const bytes = Buffer.from([
            0,
            255,
            10,
        ]);
        const response = await get('/?file=photo.PNG', { 'public/images/photo.PNG': bytes });

        expect(response.statusCode).toBe(200);
        expect(response.headers['content-type']).toBe('image/png');
        expect(response.rawPayload).toEqual(bytes);
    });

    it('serves the first path when several files have the name', async () => {
        const response = await get('/?note=Post', {
            'public/b/Post.md': 'second',
            'public/a/Post.md': 'first',
        });

        expect(response.body).toBe('first');
    });

    it.each([
        {
            name: 'a note outside the public folder',
            vaultFiles: {
                'Post.md': 'private',
                'public/Other.md': 'public',
            },
        },
        {
            name: 'a vault without the public folder',
            vaultFiles: { 'Post.md': 'private' },
        },
    ])('answers 404 for $name', async ({ vaultFiles }) => {
        const response = await get('/?note=Post', vaultFiles);

        expect(response.statusCode).toBe(404);
    });

    it.each([
        '/',
        '/?note=',
        '/?file=photo',
        '/?note=Post&file=photo.png',
    ])('answers 400 for %s', async (url) => {
        const response = await get(url, {});

        expect(response.statusCode).toBe(400);
    });
});
