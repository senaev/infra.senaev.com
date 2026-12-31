import { mkdir, rm } from 'node:fs/promises';

import Fastify, { type FastifyInstance } from 'fastify';
import {
    afterEach, beforeEach, describe, expect, it,
} from 'vitest';

import { logger } from '../logger';
import { UploadStore } from '../uploads/uploadStore';

import { registerUploadRoute } from './registerUploadRoute';

const UPLOADS = '/work/uploads';

let uploads: UploadStore;
let server: FastifyInstance;

beforeEach(async () => {
    await rm('/work', {
        recursive: true,
        force: true,
    });
    await mkdir(UPLOADS, { recursive: true });
    uploads = new UploadStore({
        directory: UPLOADS,
        ttlMs: 60_000,
        maxBytes: 1000,
        maxStoredBytes: 2000,
    });
    // The route without mTLS: the caller allowlists are tested with the mTLS helpers.
    server = Fastify();
    await server.register((scope, _options, done) => {
        registerUploadRoute(scope, {
            uploads,
            logger,
        });
        done();
    });
});

afterEach(async () => {
    await server.close();
});

describe('transcriber upload route', () => {
    it.each([
        { 'content-type': 'application/octet-stream' },
        { 'content-type': 'audio/mpeg' },
        { 'content-type': 'text/plain' },
        { 'content-type': 'application/json' },
        {},
    ])('stores an upload with the headers %j', async (headers) => {
        const { uploadId, uploadToken } = uploads.create();
        const response = await server.inject({
            method: 'PUT',
            url: `/transcriber/uploads/${uploadId}`,
            headers: {
                ...headers,
                authorization: `Bearer ${uploadToken}`,
            },
            payload: Buffer.from('audio bytes'),
        });

        const reply: unknown = response.json();

        expect(response.statusCode).toBe(201);
        expect(reply).toEqual({
            status: 'ok',
            uploadId,
            size: 11,
        });
    });

    it('accepts the authorization scheme in any case', async () => {
        const { uploadId, uploadToken } = uploads.create();
        const response = await server.inject({
            method: 'PUT',
            url: `/transcriber/uploads/${uploadId}`,
            headers: { authorization: `bearer ${uploadToken}` },
            payload: Buffer.from('audio'),
        });

        expect(response.statusCode).toBe(201);
    });

    it('refuses an upload without its token', async () => {
        const { uploadId } = uploads.create();
        const response = await server.inject({
            method: 'PUT',
            url: `/transcriber/uploads/${uploadId}`,
            headers: { 'content-type': 'application/octet-stream' },
            payload: Buffer.from('audio'),
        });

        const reply: unknown = response.json();

        expect(response.statusCode).toBe(401);
        expect(reply).toMatchObject({ code: 'unauthorized' });
    });
});
