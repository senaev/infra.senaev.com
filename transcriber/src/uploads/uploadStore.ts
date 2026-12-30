import {
    randomBytes, randomUUID, timingSafeEqual,
} from 'node:crypto';
import {
    type FileHandle, open, rm,
} from 'node:fs/promises';
import { join } from 'node:path';

import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import type { AbsolutePath } from 'senaev-utils/src/types/Path/AbsolutePath';
import type { ISODateString } from 'senaev-utils/src/types/Time/ISODateString/ISODateString';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';
import { sha256 } from 'senaev-utils/src/utils/crypto/sha256/sha256';
import type { Timestamp } from 'senaev-utils/src/types/Time/Timestamp';

/**
 * `claimed`: a queued transcription holds the file until it starts and takes it. `taken`: the
 * running transcription owns the file and removes it; the slot stays to recognize a retry.
 */
type UploadState = 'waiting' | 'receiving' | 'ready' | 'claimed' | 'taken';

type Upload = {
    tokenHash: Buffer;
    expiresAt: Timestamp;
    state: UploadState;
    path: AbsolutePath;
    /** What the file of the slot holds on the disk, while it is received and until it is removed. */
    size: Bytes;
    /** The `requestId` of the transcription that claimed the file, when it sent one. */
    requestId: string | undefined;
};

/** `retry`: the same request claimed the file before, so the operation manager deduplicates it. */
export type ClaimResult = 'claimed' | 'retry';

export type CreatedUpload = {
    uploadId: string;
    uploadToken: string;
    expiresAt: ISODateString;
};

/**
 * How long a claim lasts. Only a transcription cancelled in the queue never takes its file, so
 * this bounds how long such a file stays on the disk, and how long a retry is recognized.
 */
const CLAIM_TTL_MS: Milliseconds = 24 * 60 * 60 * 1000;

export type ReceiveResult =
    | { kind: 'stored'; size: Bytes }
    | { kind: 'not_found' }
    | { kind: 'unauthorized' }
    | { kind: 'conflict' }
    | { kind: 'too_large' }
    | { kind: 'storage_full' }
    | { kind: 'interrupted' };

/**
 * One-time upload slots, in memory: a restart forgets them, and the start of the service removes
 * their files. A slot takes one file, authenticated with its token, and gives it to one
 * transcription. A slot that is not claimed within `ttlMs` is removed with its file. All the files
 * together, queued ones included, stay within `maxStoredBytes`, so the disk never fills up.
 */
export class UploadStore {
    private readonly uploads = new Map<string, Upload>();
    private readonly directory: AbsolutePath;
    private readonly ttlMs: Milliseconds;
    private readonly maxBytes: Bytes;
    private readonly maxStoredBytes: Bytes;

    public constructor({
        directory, ttlMs, maxBytes, maxStoredBytes,
    }: {
        directory: AbsolutePath;
        ttlMs: Milliseconds;
        /** For one file. */
        maxBytes: Bytes;
        /** For all the files of the slots together. */
        maxStoredBytes: Bytes;
    }) {
        this.directory = directory;
        this.ttlMs = ttlMs;
        this.maxBytes = maxBytes;
        this.maxStoredBytes = maxStoredBytes;
    }

    public create(): CreatedUpload {
        const uploadId = randomUUID();
        const uploadToken = randomBytes(32).toString('base64url');
        const expiresAt = Date.now() + this.ttlMs;

        this.uploads.set(uploadId, {
            tokenHash: sha256(uploadToken),
            expiresAt,
            state: 'waiting',
            path: join(this.directory, uploadId),
            size: 0,
            requestId: undefined,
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

        const tokenHash = sha256(token);

        if (!timingSafeEqual(upload.tokenHash, tokenHash)) {
            return { kind: 'unauthorized' };
        }

        if (upload.state !== 'waiting') {
            return { kind: 'conflict' };
        }

        if (declaredBytes !== undefined && declaredBytes > this.maxBytes) {
            return { kind: 'too_large' };
        }

        const isOverBudget = (bytes: Bytes) => this.storedBytes() + bytes > this.maxStoredBytes;

        if (declaredBytes !== undefined && isOverBudget(declaredBytes)) {
            return { kind: 'storage_full' };
        }

        upload.state = 'receiving';

        let handle: FileHandle;

        try {
            handle = await open(upload.path, 'w');
        } catch (error) {
            // Nothing was written: a retry may upload again.
            upload.state = 'waiting';
            throw error;
        }

        let result: ReceiveResult | undefined;

        try {
            for await (const chunk of body) {
                if (upload.size + chunk.byteLength > this.maxBytes) {
                    result = { kind: 'too_large' };
                    break;
                }

                if (isOverBudget(chunk.byteLength)) {
                    result = { kind: 'storage_full' };
                    break;
                }

                // Counted before the write, so that concurrent uploads see it.
                upload.size += chunk.byteLength;
                // Unlike `write`, `writeFile` loops until the whole chunk is written.
                await handle.writeFile(chunk);
            }
        } catch {
            result = { kind: 'interrupted' };
        } finally {
            await handle.close();
        }

        if (result !== undefined) {
            // Still `receiving` while the file is removed, so a retry cannot open it before that.
            await rm(upload.path, { force: true });
            upload.size = 0;
            upload.state = 'waiting';

            return result;
        }

        upload.state = 'ready';

        return {
            kind: 'stored',
            size: upload.size,
        };
    }

    /**
     * Reserves the uploaded file for one transcription when it is queued, so that the upload TTL
     * cannot remove the file while the transcription waits for its turn.
     */
    public claim({ uploadId, requestId }: { uploadId: string; requestId: string | undefined }): ClaimResult {
        const upload = this.findUpload(uploadId);
        const isClaimed = upload.state === 'claimed' || upload.state === 'taken';

        if (isClaimed && requestId !== undefined && upload.requestId === requestId) {
            return 'retry';
        }

        if (isClaimed) {
            throw new CommandError('conflict', 'Another transcription already uses this uploadId; call create_upload again');
        }

        if (upload.state !== 'ready') {
            throw new CommandError('conflict', 'The file is not uploaded yet; run the upload command of create_upload first');
        }

        upload.state = 'claimed';
        upload.requestId = requestId;
        upload.expiresAt = Date.now() + CLAIM_TTL_MS;

        return 'claimed';
    }

    /** Gives back the claim of a transcription that could not be queued, with a fresh TTL. */
    public release(uploadId: string): void {
        const upload = this.uploads.get(uploadId);

        if (upload?.state !== 'claimed') {
            return;
        }

        upload.state = 'ready';
        upload.requestId = undefined;
        upload.expiresAt = Date.now() + this.ttlMs;
    }

    /** Gives the claimed file to its transcription, which removes the file when it ends. */
    public take(uploadId: string): AbsolutePath {
        const upload = this.findUpload(uploadId);

        if (upload.state !== 'claimed') {
            throw new CommandError('conflict', 'The file is not claimed by a transcription');
        }

        upload.state = 'taken';

        return upload.path;
    }

    /** The transcription removed the taken file: it no longer counts, but the slot still knows retries. */
    public forgetFile(uploadId: string): void {
        const upload = this.uploads.get(uploadId);

        if (upload?.state === 'taken') {
            upload.size = 0;
        }
    }

    /**
     * Removes the expired slots and their files, except one that is still receiving. A claimed
     * slot expires only after `CLAIM_TTL_MS`; the file of a taken one belongs to its transcription.
     */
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
            if (upload.state !== 'taken') {
                await rm(upload.path, { force: true });
            }
        }

        return expired.length;
    }

    private storedBytes(): Bytes {
        let total: Bytes = 0;

        for (const upload of this.uploads.values()) {
            total += upload.size;
        }

        return total;
    }

    private findUpload(uploadId: string): Upload {
        const upload = this.uploads.get(uploadId);

        if (upload === undefined || upload.expiresAt <= Date.now()) {
            throw new CommandError('not_found', 'Unknown or expired uploadId; call create_upload again');
        }

        return upload;
    }
}
