import type { FastifyInstance } from 'fastify';
import { CommandError } from 'senaev-utils/src/commands/CommandError';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { isNonEmptyString } from 'senaev-utils/src/utils/String/NonEmptyString/NonEmptyString';

import { logger } from '../logger';
import type { ServerIndex } from '../sync-server/ServerIndex';
import type { VaultFileManager } from '../vault-store/VaultFileManager';

import { sendBadRequest } from './sendBadRequest';
import { sendError } from './sendError';

/** `readFile` of `SyncApi` from `senaev-utils/src/obsidianSync/SyncApi.ts`. */
export function registerSyncFileRoute(server: Pick<FastifyInstance, 'get'>, { index, files }: {
    index: ServerIndex;
    files: Pick<VaultFileManager, 'read'>;
}): void {
    server.get<{
        Querystring: { device?: unknown; path?: unknown };
    }>('/obsidian-sync/files', async (request, reply) => {
        const { device, path } = request.query;

        if (!isNonEmptyString(device)) {
            return sendBadRequest(reply, 'Query parameter "device" must be the name of the device');
        }

        if (!isNonEmptyString(path)) {
            return sendBadRequest(reply, 'Query parameter "path" must be the path of the file');
        }

        try {
            const row = index.getRow(path);

            // The index has only the synced files, so a device cannot read any other file of the vault.
            if (row?.entry.type !== 'file') {
                throw new CommandError('not_found', 'There is no such file now, ask for the changes again');
            }

            const content = await files.read({
                path,
                maxBytes: Number.MAX_SAFE_INTEGER,
                execution: createCommandExecution(),
            });

            logger.info({
                device,
                ...row,
            }, '⬇️ Downloaded by a device');

            return reply.code(200).type('application/octet-stream').send(content);
        } catch (error) {
            logger.warn({
                err: error,
                device,
                path,
            }, '⚠️ A device could not download a file');

            return sendError({
                reply,
                error,
                action: 'send a file to a device',
            });
        }
    });
}
