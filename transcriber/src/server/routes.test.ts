import { mkdir, rm } from 'node:fs/promises';

import Fastify, { type FastifyInstance } from 'fastify';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { logger } from '../logger';
import { transcribeAudio } from '../pipeline/transcribeAudio';
import { UploadStore } from '../uploads/uploadStore';

import { registerToolRoutes } from './registerToolRoutes';
import { registerUploadRoute } from './registerUploadRoute';

vi.mock('../pipeline/transcribeAudio', () => {
    return { transcribeAudio: vi.fn() };
});

const UPLOADS = '/work/uploads';

let uploads: UploadStore;
let server: FastifyInstance;

beforeEach(async () => {
    await rm('/work', {
        recursive: true,
        force: true,
    });
    await mkdir(UPLOADS, { recursive: true });
    vi.mocked(transcribeAudio).mockReset();
    vi.mocked(transcribeAudio).mockResolvedValue({
        transcript: '[00:00:00] Speaker 1: Hi.',
        speakerCount: 1,
        durationSeconds: 1,
        language: 'english',
    });
    uploads = new UploadStore({
        directory: UPLOADS,
        ttlMs: 60_000,
        maxBytes: 1000,
        maxStoredBytes: 2000,
    });
    // The routes without mTLS: the caller allowlists are tested with the mTLS helpers.
    server = Fastify();
    registerToolRoutes(server, {
        config: {
            uploads,
            workDirectory: '/work/transcriptions',
            groqApiKey: 'test-key',
            diarization: {
                modelsDirectory: '/models',
                threads: 1,
            },
        },
        uploads,
        mcpDomain: 'mcp.example.com',
        logger,
    });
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

async function createUpload() {
    const response = await server.inject({
        method: 'POST',
        url: '/tools/create_upload',
        payload: {},
    });

    return response.json<{ uploadId: string; uploadToken: string; uploadUrl: string; command: string }>();
}

describe('transcriber routes', () => {
    it('creates an upload with a ready command for the public URL', async () => {
        const upload = await createUpload();

        expect(upload.uploadUrl).toBe(`https://mcp.example.com/transcriber/uploads/${upload.uploadId}`);
        expect(upload.command).toContain(`Authorization: Bearer ${upload.uploadToken}`);
        expect(upload.command).toContain(upload.uploadUrl);
    });

    it.each([
        { 'content-type': 'application/octet-stream' },
        { 'content-type': 'audio/mpeg' },
        {},
    ])('stores an upload with the headers %j', async (headers) => {
        const { uploadId, uploadToken } = await createUpload();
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

    it('refuses an upload without its token', async () => {
        const { uploadId } = await createUpload();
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

    it('runs a transcription as an operation with the long default timeout', async () => {
        const { uploadId, uploadToken } = await createUpload();

        await server.inject({
            method: 'PUT',
            url: `/transcriber/uploads/${uploadId}`,
            headers: {
                'content-type': 'application/octet-stream',
                authorization: `Bearer ${uploadToken}`,
            },
            payload: Buffer.from('audio'),
        });

        const response = await server.inject({
            method: 'POST',
            url: '/tools/transcribe',
            payload: { uploadId },
        });
        const reply: unknown = response.json();

        // The operation ends at once, so its result comes with the launch reply.
        expect(reply).toMatchObject({
            status: 'ok',
            transcript: '[00:00:00] Speaker 1: Hi.',
            operation: {
                tool: 'transcribe',
                state: 'completed',
                timeoutSeconds: 3 * 60 * 60,
            },
        });
        expect(transcribeAudio).toHaveBeenCalledTimes(1);
    });

    it('returns the first operation for a retry with the same requestId', async () => {
        const { uploadId, uploadToken } = await createUpload();

        await server.inject({
            method: 'PUT',
            url: `/transcriber/uploads/${uploadId}`,
            headers: {
                'content-type': 'application/octet-stream',
                authorization: `Bearer ${uploadToken}`,
            },
            payload: Buffer.from('audio'),
        });

        const launch = () => server.inject({
            method: 'POST',
            url: '/tools/transcribe',
            payload: {
                uploadId,
                requestId: 'request-1',
            },
        });
        const first = await launch();
        const retry = await launch();
        const firstReply = first.json<{ operation: { operationId: string } }>();
        const retryReply = retry.json<{ status: string; operation: { operationId: string } }>();

        expect(retryReply.status).toBe('ok');
        expect(retryReply.operation.operationId).toBe(firstReply.operation.operationId);
        expect(transcribeAudio).toHaveBeenCalledTimes(1);
    });

    it('refuses a parallel transcription', async () => {
        const response = await server.inject({
            method: 'POST',
            url: '/tools/transcribe',
            payload: {
                uploadId: 'any',
                executionPolicy: 'parallel',
            },
        });
        const reply: unknown = response.json();

        expect(reply).toMatchObject({
            status: 'error',
            code: 'invalid_arguments',
        });
        expect(transcribeAudio).not.toHaveBeenCalled();
    });

    it('refuses an unknown upload before it queues the transcription', async () => {
        const response = await server.inject({
            method: 'POST',
            url: '/tools/transcribe',
            payload: { uploadId: 'unknown' },
        });
        const reply: unknown = response.json();

        expect(reply).toMatchObject({
            status: 'error',
            code: 'not_found',
        });
        expect(reply).not.toHaveProperty('operation');
        expect(transcribeAudio).not.toHaveBeenCalled();
    });
});
