import type { IncomingMessage } from 'node:http';

import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import { TRANSCRIBER_UPLOADS_PATH, type TranscriberUploadReply } from 'senaev-utils/src/transcriber/transcriberContract';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import { parseBearerToken } from 'senaev-utils/src/utils/auth/bearerToken/bearerToken';

import type { ReceiveResult, UploadStore } from '../uploads/uploadStore';

const ERRORS: Record<Exclude<ReceiveResult['kind'], 'stored'>, { statusCode: number; message: string }> = {
    not_found: {
        statusCode: 404,
        message: 'Unknown or expired upload; call create_upload again',
    },
    unauthorized: {
        statusCode: 401,
        message: 'Send the uploadToken of create_upload as "Authorization: Bearer <uploadToken>"',
    },
    conflict: {
        statusCode: 409,
        message: 'This upload already has a file',
    },
    too_large: {
        statusCode: 413,
        message: 'The file is too large',
    },
    storage_full: {
        statusCode: 507,
        message: 'The queued uploads fill the storage; retry after a transcription finishes',
    },
    interrupted: {
        statusCode: 400,
        message: 'The upload was interrupted; run the same command again',
    },
};

function readDeclaredBytes(header: string | undefined): Bytes | undefined {
    const bytes = Number(header);

    if (header === undefined || !Number.isSafeInteger(bytes)) {
        return undefined;
    }

    return bytes;
}

/**
 * `PUT <TRANSCRIBER_UPLOADS_PATH>/<uploadId>` with the file as the body, streamed to disk. Only for
 * the mTLS scope of `UPLOAD_CALLERS`: Traefik forwards it from the public mcp.senaev.com.
 */
export function registerUploadRoute(
    server: Pick<FastifyInstance, 'addContentTypeParser' | 'put' | 'removeAllContentTypeParsers'>,
    { uploads, logger }: { uploads: Pick<UploadStore, 'receive'>; logger: FastifyBaseLogger }
): void {
    // Leaves the body unread for the handler, whatever its content type: the built-in JSON and
    // text parsers would take precedence over the wildcard. Call it in an encapsulated scope.
    server.removeAllContentTypeParsers();
    server.addContentTypeParser('*', (_request, payload, done) => {
        done(null, payload);
    });

    server.put<{ Params: { uploadId: string } }>(`${TRANSCRIBER_UPLOADS_PATH}/:uploadId`, async (request, reply) => {
        const token = parseBearerToken(request.headers.authorization) ?? '';
        // Fastify does not parse a body without a content type, so it is still in the raw request.
        const body = (request.body ?? request.raw) as IncomingMessage;
        const result = await uploads.receive({
            uploadId: request.params.uploadId,
            token,
            declaredBytes: readDeclaredBytes(request.headers['content-length']),
            body,
        });

        if (result.kind === 'stored') {
            logger.info({ size: result.size }, '📥 Audio file uploaded');

            const reply201: TranscriberUploadReply = {
                status: 'ok',
                uploadId: request.params.uploadId,
                size: result.size,
            };

            return reply.code(201).send(reply201);
        }

        logger.warn({ result: result.kind }, '⚠️ Audio file upload refused');

        const { statusCode, message } = ERRORS[result.kind];
        const errorReply: TranscriberUploadReply = {
            status: 'error',
            code: result.kind,
            message,
        };

        // A refused upload is not read: close the connection rather than wait for its body.
        return reply.code(statusCode).header('Connection', 'close').send(errorReply);
    });
}
