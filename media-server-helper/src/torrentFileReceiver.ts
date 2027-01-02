import Fastify, { type FastifyInstance } from 'fastify';
import type { ValueSignal } from 'senaev-utils/src/utils/ValueSignal/ValueSignal';
import { createMtlsFastifyServer } from 'senaev-utils/src/utils/mtls/createMtlsFastifyServer';
import type { TlsCredentials } from 'senaev-utils/src/utils/mtls/tlsCredentials';

import { ALLOWED_CALLERS } from './MTLS_CLIENTS';
import { logger } from './logger';
import { registerTorrentFileRoutes } from './registerTorrentFileRoutes';

const PORT = 8443;
// cluster-helper sends the Base64-encoded torrent inside a JSON body.
const BODY_LIMIT_BYTES = 50 * 1024 * 1024;

export function createTorrentFileReceiver(
    credentials: ValueSignal<TlsCredentials>,
    writeFile: (buffer: Buffer, fileName: string) => string
) {
    const server = createMtlsFastifyServer({
        Fastify,
        logger,
        credentials,
        allowedCallers: ALLOWED_CALLERS,
        bodyLimit: BODY_LIMIT_BYTES,
        logController: undefined,
    });

    // Only the raw server type (HTTPS) differs from the plain instance; the routes do not use it.
    registerTorrentFileRoutes(server as unknown as FastifyInstance, writeFile);

    return server;
}

/**
 * Receives torrent files on an mTLS port. There is no plain HTTP port and no probe: the only
 * caller is cluster-helper, which reports a failed delivery to the Telegram chat.
 */
export async function runTorrentFileReceiver(
    credentials: ValueSignal<TlsCredentials>,
    writeFile: (buffer: Buffer, fileName: string) => string
): Promise<void> {
    const server = createTorrentFileReceiver(credentials, writeFile);

    await server.listen({
        port: PORT,
        host: '0.0.0.0',
    });
    logger.info({ port: PORT }, '✅ Torrent file receiver listening');
}
