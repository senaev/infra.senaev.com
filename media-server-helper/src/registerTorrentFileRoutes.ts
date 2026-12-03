import type { FastifyInstance } from 'fastify';
import { isObjectOrArray } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';

import { logger } from './logger';

type TorrentFileRequestBody = {
    fileName: string;
    contentBase64: string;
};

function isTorrentFileRequestBody(value: unknown): value is TorrentFileRequestBody {
    return (
        isObjectOrArray(value) && isString(value.fileName) && isString(value.contentBase64)
    );
}

function badRequest(message: string): Error & { statusCode: number } {
    return Object.assign(new Error(message), { statusCode: 400 });
}

/**
 * Writes the received torrent files to the disk, so only for the mTLS server of
 * `createTorrentFileReceiver`, which allows only `ALLOWED_CALLERS`.
 */
export function registerTorrentFileRoutes(
    server: Pick<FastifyInstance, 'post'>,
    writeFile: (buffer: Buffer, fileName: string) => string
): void {
    server.post<{ Body: unknown }>('/torrent-files', (request, reply) => {
        if (!isTorrentFileRequestBody(request.body)) {
            logger.error({ bodyType: typeof request.body }, '❌ Invalid torrent file request body');
            throw badRequest('Invalid torrent file request body');
        }

        const buffer = Buffer.from(request.body.contentBase64, 'base64');

        if (buffer.length === 0) {
            logger.error({ fileName: request.body.fileName }, '❌ Received empty torrent file');
            throw badRequest('Empty torrent file');
        }

        const path = writeFile(buffer, request.body.fileName);

        logger.info({ path }, '✅ Wrote torrent file from HTTP request');

        return reply.send('OK');
    });
}
