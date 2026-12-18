import {
    mkdir, readdir, readFile, rm,
} from 'node:fs/promises';

import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { UploadStore } from './uploadStore';

const DIRECTORY = '/work/uploads';
const TTL_MS = 60_000;

async function* body(...chunks: string[]): AsyncIterable<Uint8Array> {
    for (const chunk of chunks) {
        yield Buffer.from(chunk);
    }
}

let store: UploadStore;

beforeEach(async () => {
    vi.useFakeTimers();
    await rm(DIRECTORY, {
        recursive: true,
        force: true,
    });
    await mkdir(DIRECTORY, { recursive: true });
    store = new UploadStore({
        directory: DIRECTORY,
        ttlMs: TTL_MS,
        maxBytes: 10,
    });
});

afterEach(() => {
    vi.useRealTimers();
});

describe('UploadStore', () => {
    it('stores one file with the token and gives it to one transcription', async () => {
        const { uploadId, uploadToken } = store.create();
        const result = await store.receive({
            uploadId,
            token: uploadToken,
            declaredBytes: undefined,
            body: body('abc', 'def'),
        });

        expect(result).toEqual({
            kind: 'stored',
            size: 6,
        });

        store.claim(uploadId);

        const path = store.take(uploadId);
        const content = await readFile(path, 'utf8');

        expect(content).toBe('abcdef');
        expect(() => store.take(uploadId)).toThrow('Unknown or expired uploadId');
    });

    it('refuses a wrong token, a second upload and a file not uploaded yet', async () => {
        const { uploadId, uploadToken } = store.create();

        expect(() => store.claim(uploadId)).toThrow('not uploaded yet');

        const wrongToken = await store.receive({
            uploadId,
            token: 'wrong',
            declaredBytes: undefined,
            body: body('abc'),
        });

        expect(wrongToken).toEqual({ kind: 'unauthorized' });
        await store.receive({
            uploadId,
            token: uploadToken,
            declaredBytes: undefined,
            body: body('abc'),
        });

        const second = await store.receive({
            uploadId,
            token: uploadToken,
            declaredBytes: undefined,
            body: body('abc'),
        });

        expect(second).toEqual({ kind: 'conflict' });
    });

    it('removes a file over the limit and allows another try', async () => {
        const { uploadId, uploadToken } = store.create();
        const upload = (chunks: string[], declaredBytes: number | undefined) => store.receive({
            uploadId,
            token: uploadToken,
            declaredBytes,
            body: body(...chunks),
        });

        const declaredTooLarge = await upload(['abc'], 11);

        expect(declaredTooLarge).toEqual({ kind: 'too_large' });

        const streamedTooLarge = await upload([
            '123456',
            '789012',
        ], undefined);

        expect(streamedTooLarge).toEqual({ kind: 'too_large' });

        const files = await readdir(DIRECTORY);

        expect(files).toEqual([]);

        const retry = await upload(['abc'], 3);

        expect(retry).toEqual({
            kind: 'stored',
            size: 3,
        });
    });

    it('removes an expired upload with its file', async () => {
        const { uploadId, uploadToken } = store.create();

        await store.receive({
            uploadId,
            token: uploadToken,
            declaredBytes: undefined,
            body: body('abc'),
        });
        vi.advanceTimersByTime(TTL_MS);

        expect(() => store.claim(uploadId)).toThrow('Unknown or expired uploadId');
        const removed = await store.removeExpired();
        const files = await readdir(DIRECTORY);

        expect(removed).toBe(1);
        expect(files).toEqual([]);
    });

    it('keeps a claimed file past the upload TTL for one transcription only', async () => {
        const { uploadId, uploadToken } = store.create();

        await store.receive({
            uploadId,
            token: uploadToken,
            declaredBytes: undefined,
            body: body('abc'),
        });
        store.claim(uploadId);
        expect(() => store.claim(uploadId)).toThrow('Another transcription already uses this uploadId');
        vi.advanceTimersByTime(TTL_MS * 2);

        const removed = await store.removeExpired();
        const path = store.take(uploadId);

        expect(removed).toBe(0);
        expect(path).toBe(`${DIRECTORY}/${uploadId}`);
    });

    it('gives a released claim a fresh upload TTL', async () => {
        const { uploadId, uploadToken } = store.create();

        await store.receive({
            uploadId,
            token: uploadToken,
            declaredBytes: undefined,
            body: body('abc'),
        });
        store.claim(uploadId);
        vi.advanceTimersByTime(TTL_MS * 2);
        store.release(uploadId);

        expect(() => store.take(uploadId)).toThrow('not claimed');
        store.claim(uploadId);

        const path = store.take(uploadId);

        expect(path).toBe(`${DIRECTORY}/${uploadId}`);
    });
});
