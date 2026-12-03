import Fastify from 'fastify';
import { createHealthServer } from 'senaev-utils/src/utils/http/createHealthServer';

import { logger } from './logger';

/**
 * The health checks of the kubelet. No ingress points at this port, and no service calls it: every
 * caller inside the cluster uses the mTLS server (`createMtlsServer`).
 */
export function createInternalServer({ isReady }: { isReady: () => boolean }) {
    const server = createHealthServer({
        Fastify,
        logger,
    });

    server.get('/health/ready', (_request, reply) => {
        if (!isReady()) {
            reply.code(503).send({ status: 'not-ready' });

            return;
        }

        reply.code(200).send({ status: 'ready' });
    });

    return server;
}
