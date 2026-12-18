import {
    createHash, randomBytes, randomUUID, timingSafeEqual,
} from 'node:crypto';
import { open, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';

type UploadState = 'waiting' | 'receiving' | 'ready';

type Upload = {
    tokenHash: Buffer;
    expiresAt: number;
    state: UploadState;
    path: string;
};

export type CreatedUpload = {
    uploadId: string;
    uploadToken: string;
    expiresAt: string;
};

export type ReceiveResult =
    | { kind: 'stored'; size: Bytes }
    | { kind: 'not_found' }
    | { kind: 'unauthorized' }
    | { kind: 'conflict' }
    | { kind: 'too_large' }
    | { kind: 'interrupted' };

function hashToken(token: string): Buffer {
    return createHash('sha256').update(token).digest();
}

/**
 * One-time upload slots, in memory: a restart forgets them, and the start of the service removes
 * their files. A slot takes one file, authenticated with its token, and gives it to one
 * transcription. A slot that is not taken within `ttlMs` is removed with its file.
 */
export class UploadStore {
    private readonly uploads = new Map<string, Upload>();
    private readonly directory: string;
    private readonly ttlMs: number;
    private readonly maxBytes: Bytes;

    public constructor({
        directory, ttlMs, maxBytes,
    }: { directory: string; ttlMs: number; maxBytes: Bytes }) {
        this.directory = directory;
        this.ttlMs = ttlMs;
        this.maxBytes = maxBytes;
    }

    public create(): CreatedUpload {
        const uploadId = randomUUID();
        const uploadToken = randomBytes(32).toString('base64url');
        const expiresAt = Date.now() + this.ttlMs;

        this.uploads.set(uploadId, {
            tokenHash: hashToken(uploadToken),
            expiresAt,
            state: 'waiting',
            path: join(this.directory, uploadId),
        });

        return {
            uploadId,
            uploadToken,
            expiresAt: new Date(expiresAt).toISOString(),
        };
    }

    /** Stores the body as the file of the slot. A failed upload can be repeated. */
    public async receive({
        uploadId, token, declaredBytes, body,
    }: {
        uploadId: string;
        token: string;
        /** The Content-Length header, when the client sent one. */
        declaredBytes: Bytes | undefined;
        body: AsyncIterable<Uint8Array>;
    }): Promise<ReceiveResult> {
        const upload = this.uploads.get(uploadId);

        if (upload === undefined || upload.expiresAt <= Date.now()) {
            return { kind: 'not_found' };
        }

        const tokenHash = hashToken(token);

        if (!timingSafeEqual(upload.tokenHash, tokenHash)) {
            return { kind: 'unauthorized' };
        }

        if (upload.state !== 'waiting') {
            return { kind: 'conflict' };
        }

        if (declaredBytes !== undefined && declaredBytes > this.maxBytes) {
            return { kind: 'too_large' };
        }

        upload.state = 'receiving';

        const handle = await open(upload.path, 'w');
        let size = 0;
        let result: ReceiveResult | undefined;

        try {
            for await (const chunk of body) {
                size += chunk.byteLength;
                if (size > this.maxBytes) {
                    result = { kind: 'too_large' };
                    break;
                }

                await handle.write(chunk);
            }
        } catch {
            result = { kind: 'interrupted' };
        } finally {
            await handle.close();
        }

        if (result !== undefined) {
            upload.state = 'waiting';
            await rm(upload.path, { force: true });

            return result;
        }

        upload.state = 'ready';

        return {
            kind: 'stored',
            size,
        };
    }

    /** Gives the uploaded file to its only transcription, which removes the file when it ends. */
    public take(uploadId: string): string {
        const upload = this.uploads.get(uploadId);

        if (upload === undefined || upload.expiresAt <= Date.now()) {
            throw new CommandError('not_found', 'Unknown or expired uploadId; call create_upload again');
        }

        if (upload.state !== 'ready') {
            throw new CommandError('conflict', 'The file is not uploaded yet; run the upload command of create_upload first');
        }

        this.uploads.delete(uploadId);

        return upload.path;
    }

    /** Removes the expired slots and their files, except one that is still receiving. */
    public async removeExpired(): Promise<number> {
        const now = Date.now();
        const expired = [...this.uploads].filter(([
            , upload,
        ]) => upload.expiresAt <= now && upload.state !== 'receiving');

        for (const [
            uploadId,
            upload,
        ] of expired) {
            this.uploads.delete(uploadId);
            await rm(upload.path, { force: true });
        }

        return expired.length;
    }
}
