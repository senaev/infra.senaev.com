import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import Fastify from 'fastify';
import {
    TRANSCRIBER_MAX_FILE_BYTES, TRANSCRIBER_UPLOAD_TTL_SECONDS,
} from 'senaev-utils/src/transcriber/transcriberContract';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';
import { createHealthServer } from 'senaev-utils/src/utils/http/createHealthServer';
import { watchTlsCredentials } from 'senaev-utils/src/utils/mtls/watchTlsCredentials';
import { createShutdownController } from 'senaev-utils/src/utils/process/createShutdownController';

import { DIARIZATION_MODELS_DIRECTORY, WORK_DIRECTORY } from './DIRECTORIES';
import {
    DIARIZATION_THREADS, GROQ_API_KEY, MCP_DOMAIN,
} from './env';
import { logger } from './logger';
import { createTranscriberServer } from './server/createTranscriberServer';
import { UploadStore } from './uploads/uploadStore';

const HOST = '0.0.0.0';
const MTLS_PORT = 8443;
const HEALTH_PORT = 8081;
const CLEANUP_INTERVAL_MS: Milliseconds = 5 * 60 * 1000;
/**
 * The uploads, queued ones included, within the `workSizeLimit` of 3 GiB (Helm values), which
 * also holds the files of the running transcription: a ChatGPT file of up to 500 MiB and its
 * decoded audio, about 330 MiB for 3 hours. A volume over its limit would evict the pod.
 */
const MAX_STORED_UPLOAD_BYTES: Bytes = 2 * 1024 * 1024 * 1024;

const subscribeShutdown = createShutdownController(
    process,
    (error) => logger.error(error, '❌ Transcriber shutdown failed')
);

async function main(): Promise<void> {
    const uploadsDirectory = join(WORK_DIRECTORY, 'uploads');
    const transcriptionsDirectory = join(WORK_DIRECTORY, 'transcriptions');

    // The files of a previous process are of uploads and transcriptions that it forgot.
    for (const directory of [
        uploadsDirectory,
        transcriptionsDirectory,
    ]) {
        await rm(directory, {
            recursive: true,
            force: true,
        });
        await mkdir(directory, { recursive: true });
    }

    const uploads = new UploadStore({
        directory: uploadsDirectory,
        ttlMs: TRANSCRIBER_UPLOAD_TTL_SECONDS * 1000,
        maxBytes: TRANSCRIBER_MAX_FILE_BYTES,
        maxStoredBytes: MAX_STORED_UPLOAD_BYTES,
    });
    const cleanupTimer = setInterval(() => {
        uploads.removeExpired().then(
            (removed) => logger.info({ removed }, '🧹 Removed expired uploads'),
            (error: unknown) => logger.error(error, '❌ Failed to remove expired uploads')
        );
    }, CLEANUP_INTERVAL_MS);
    const certificates = await watchTlsCredentials({ logger });
    const server = await createTranscriberServer({
        credentials: certificates.credentials,
        config: {
            uploads,
            workDirectory: transcriptionsDirectory,
            groqApiKey: GROQ_API_KEY,
            diarization: {
                modelsDirectory: DIARIZATION_MODELS_DIRECTORY,
                threads: DIARIZATION_THREADS,
            },
        },
        uploads,
        mcpDomain: MCP_DOMAIN,
    });
    const healthServer = createHealthServer({
        Fastify,
        logger,
    });

    subscribeShutdown(() => {
        clearInterval(cleanupTimer);
        certificates.stop();
    });
    subscribeShutdown(() => Promise.all([
        server.close(),
        healthServer.close(),
    ]));

    await Promise.all([
        server.listen({
            port: MTLS_PORT,
            host: HOST,
        }),
        healthServer.listen({
            port: HEALTH_PORT,
            host: HOST,
        }),
    ]);
    logger.info({
        mtlsPort: MTLS_PORT,
        healthPort: HEALTH_PORT,
    }, '✅ Transcriber listening');
}

// A failed start is an unhandled rejection: Node prints it and exits with 1.
void main();
