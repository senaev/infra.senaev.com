// The entry point of the nextjs-app container, instead of the `server.js` of the standalone build:
// `next start` cannot ask for a client certificate. esbuild bundles this file next to that
// `server.js` (`npm run build`); `next` itself stays external, from the standalone node_modules.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import next from 'next';
import { createLogger } from 'senaev-utils/src/utils/createLogger';
import { watchTlsCredentials } from 'senaev-utils/src/utils/mtls/watchTlsCredentials';
import { createShutdownController } from 'senaev-utils/src/utils/process/createShutdownController';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';

import { createServers } from './createServers';

/** Traefik and vmagent, with their client certificates (MTLS_CLIENTS.ts). */
const MTLS_PORT = 8443;
/** The kubelet probes only: `GET /api/health`. */
const HEALTH_PORT = 8080;
const HOST = '0.0.0.0';

async function main(): Promise<void> {
    const logger = createLogger({ name: 'nextjs-app' });
    const subscribeShutdown = createShutdownController(
        process,
        (error) => logger.error(error, '❌ Failed to close a part of the service')
    );

    // What the generated server.js does: the config that `next build` resolved, from this folder.
    const dir = __dirname;

    process.chdir(dir);
    const requiredServerFilesPath = join(dir, '.next/required-server-files.json');
    const requiredServerFiles = readFileSync(requiredServerFilesPath, 'utf8');
    const { config } = JSON.parse(requiredServerFiles) as { config: JsonObject };

    process.env.__NEXT_PRIVATE_STANDALONE_CONFIG = JSON.stringify(config);

    const app = next({
        dev: false,
        dir,
        conf: config,
        customServer: true,
        hostname: HOST,
        port: MTLS_PORT,
    });

    await app.prepare();

    const certificates = await watchTlsCredentials({ logger });

    subscribeShutdown(() => certificates.stop());

    const { mtlsServer, healthServer } = await createServers({
        handle: app.getRequestHandler(),
        credentials: certificates.credentials,
        logger,
    });

    subscribeShutdown(async () => {
        await Promise.all([
            mtlsServer.close(),
            healthServer.close(),
        ]);
    });

    await healthServer.listen({
        port: HEALTH_PORT,
        host: HOST,
    });
    await mtlsServer.listen({
        port: MTLS_PORT,
        host: HOST,
    });
    logger.info({
        mtlsPort: MTLS_PORT,
        healthPort: HEALTH_PORT,
    }, '✅ nextjs-app listening');
}

main().catch((error: unknown) => {
    // eslint-disable-next-line no-console
    console.error('❌ Failed to start nextjs-app', error);
    process.exit(1);
});
