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

function claimWithoutRequestId(uploadId: string) {
    return store.claim({
        uploadId,
        requestId: undefined,
    });
}

async function uploadFile(): Promise<string> {
    const { uploadId, uploadToken } = store.create();

    await store.receive({
        uploadId,
        token: uploadToken,
        declaredBytes: undefined,
        body: body('abc'),
    });

    return uploadId;
}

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
        maxStoredBytes: 15,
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

        claimWithoutRequestId(uploadId);

        const path = store.take(uploadId);
        const content = await readFile(path, 'utf8');

        expect(content).toBe('abcdef');
        expect(() => store.take(uploadId)).toThrow('not claimed');
    });

    it('refuses a wrong token, a second upload and a file not uploaded yet', async () => {
        const { uploadId, uploadToken } = store.create();

        expect(() => claimWithoutRequestId(uploadId)).toThrow('not uploaded yet');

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

    it('allows another try when the file cannot be opened', async () => {
        const { uploadId, uploadToken } = store.create();
        const upload = () => store.receive({
            uploadId,
            token: uploadToken,
            declaredBytes: undefined,
            body: body('abc'),
        });

        await rm(DIRECTORY, { recursive: true });
        const failed = upload();

        await expect(failed).rejects.toThrow('ENOENT');

        await mkdir(DIRECTORY, { recursive: true });
        const retry = await upload();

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

        expect(() => claimWithoutRequestId(uploadId)).toThrow('Unknown or expired uploadId');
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
        claimWithoutRequestId(uploadId);
        expect(() => claimWithoutRequestId(uploadId)).toThrow('Another transcription already uses this uploadId');
        vi.advanceTimersByTime(TTL_MS * 2);

        const removed = await store.removeExpired();
        const path = store.take(uploadId);

        expect(removed).toBe(0);
        expect(path).toBe(`${DIRECTORY}/${uploadId}`);
    });

    it('lets only a retry of the same request through a claim, also after the file is taken', async () => {
        const uploadId = await uploadFile();
        const first = store.claim({
            uploadId,
            requestId: 'request-1',
        });
        const queuedRetry = store.claim({
            uploadId,
            requestId: 'request-1',
        });

        store.take(uploadId);

        const runningRetry = store.claim({
            uploadId,
            requestId: 'request-1',
        });

        expect(first).toBe('claimed');
        expect(queuedRetry).toBe('retry');
        expect(runningRetry).toBe('retry');
        expect(() => store.claim({
            uploadId,
            requestId: 'request-2',
        })).toThrow('Another transcription already uses this uploadId');
        expect(() => claimWithoutRequestId(uploadId)).toThrow('Another transcription already uses this uploadId');
    });

    it('leaves the file of a taken slot to its transcription when the slot expires', async () => {
        const uploadId = await uploadFile();

        claimWithoutRequestId(uploadId);
        store.take(uploadId);
        vi.advanceTimersByTime(24 * 60 * 60 * 1000);

        const removed = await store.removeExpired();
        const files = await readdir(DIRECTORY);

        expect(removed).toBe(1);
        expect(files).toEqual([uploadId]);
    });

    it('refuses an upload over the storage budget until a transcription removes its file', async () => {
        const first = store.create();
        const second = store.create();
        const upload = (uploadId: string, uploadToken: string) => store.receive({
            uploadId,
            token: uploadToken,
            declaredBytes: undefined,
            body: body('12345678'),
        });

        await upload(first.uploadId, first.uploadToken);

        const full = await upload(second.uploadId, second.uploadToken);
        const files = await readdir(DIRECTORY);

        expect(full).toEqual({ kind: 'storage_full' });
        expect(files).toEqual([first.uploadId]);

        // A queued file still counts; one that its transcription removed does not.
        claimWithoutRequestId(first.uploadId);
        store.take(first.uploadId);
        store.forgetFile(first.uploadId);

        const retry = await upload(second.uploadId, second.uploadToken);

        expect(retry).toEqual({
            kind: 'stored',
            size: 8,
        });
    });

    it('refuses an upload whose declared size is over the storage budget', async () => {
        const first = store.create();
        const second = store.create();

        await store.receive({
            uploadId: first.uploadId,
            token: first.uploadToken,
            declaredBytes: undefined,
            body: body('12345678'),
        });

        const result = await store.receive({
            uploadId: second.uploadId,
            token: second.uploadToken,
            declaredBytes: 8,
            body: body(),
        });

        expect(result).toEqual({ kind: 'storage_full' });
    });

    it('gives a released claim a fresh upload TTL', async () => {
        const { uploadId, uploadToken } = store.create();

        await store.receive({
            uploadId,
            token: uploadToken,
            declaredBytes: undefined,
            body: body('abc'),
        });
        claimWithoutRequestId(uploadId);
        vi.advanceTimersByTime(TTL_MS * 2);
        store.release(uploadId);

        expect(() => store.take(uploadId)).toThrow('not claimed');
        claimWithoutRequestId(uploadId);

        const path = store.take(uploadId);

        expect(path).toBe(`${DIRECTORY}/${uploadId}`);
    });
});
