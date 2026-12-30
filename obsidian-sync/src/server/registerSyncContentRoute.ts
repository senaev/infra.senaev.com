import type { FastifyInstance } from 'fastify';
import { CommandError } from 'senaev-utils/src/commands/CommandError';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type { Sha256Hash } from 'senaev-utils/src/utils/crypto/sha256/Sha256Hash';
import { isNonEmptyString } from 'senaev-utils/src/utils/String/NonEmptyString/NonEmptyString';

import { logger } from '../logger';
import type { ServerIndex, ServerIndexRow } from '../sync-server/ServerIndex';
import type { VaultFileManager } from '../vault-store/VaultFileManager';

import { sendBadRequest } from './sendBadRequest';
import { sendError } from './sendError';

type ContentSources = {
    index: ServerIndex;
    files: Pick<VaultFileManager, 'readPart'>;
};

async function readContent({ index, files }: ContentSources, hash: Sha256Hash): Promise<{
    row: ServerIndexRow;
    content: Buffer;
}> {
    const row = index.getFileRowByHash(hash);

    if (row === undefined) {
        throw new CommandError('not_found', 'No file has this hash now, ask for the changes again');
    }

    const { bytes, hash: hashOnDisk } = await files.readPart({
        path: row.path,
        offset: 0,
        length: Number.MAX_SAFE_INTEGER,
        maxBytes: Number.MAX_SAFE_INTEGER,
        execution: createCommandExecution(),
    });

    if (hashOnDisk !== hash) {
        throw new CommandError('conflict', 'The file has just changed, ask for the changes again');
    }

    return {
        row,
        content: bytes,
    };
}

/** `readContent` of `SyncApi` from `senaev-utils/src/obsidianSync/SyncApi.ts`. */
export function registerSyncContentRoute(server: Pick<FastifyInstance, 'get'>, sources: ContentSources): void {
    server.get<{
        Params: { hash: Sha256Hash };
        Querystring: { device?: unknown };
    }>('/obsidian-sync/contents/:hash', async (request, reply) => {
        const { hash } = request.params;
        const { device } = request.query;

        if (!isNonEmptyString(device)) {
            return sendBadRequest(reply, 'Query parameter "device" must be the name of the device');
        }

        try {
            const { row, content } = await readContent(sources, hash);

            logger.info({
                device,
                ...row,
            }, '⬇️ Downloaded by a device');

            return reply.code(200).type('application/octet-stream').send(content);
        } catch (error) {
            logger.warn({
                err: error,
                device,
                hash,
            }, '⚠️ A device could not download a file');

            return sendError({
                reply,
                error,
                action: 'send a file to a device',
            });
        }
    });
}
