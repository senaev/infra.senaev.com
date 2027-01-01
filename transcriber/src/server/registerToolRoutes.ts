import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import { invalidArguments } from 'senaev-utils/src/commands/CommandError';
import { domainArguments, MANAGED_ARGUMENT_KEYS } from 'senaev-utils/src/operations/managedArguments';
import { createManagedToolService } from 'senaev-utils/src/toolServer/createManagedToolService';
import { runToolCall } from 'senaev-utils/src/toolServer/runToolCall';
import { readToolArguments } from 'senaev-utils/src/toolServer/toolArguments';
import {
    TRANSCRIBER_COMMAND_ARGUMENTS,
    TRANSCRIBER_DEFAULT_TIMEOUT_SECONDS,
    TRANSCRIBER_MAX_FILE_BYTES,
    TRANSCRIBER_TOOLS_PATH,
    TRANSCRIBER_UPLOADS_PATH,
} from 'senaev-utils/src/transcriber/transcriberContract';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';

import {
    parseTranscribeArguments, type TranscriberConfig, transcribeTool,
} from '../tools/transcribeTool';
import type { UploadStore } from '../uploads/uploadStore';

/** The managed default of 60 seconds is far too short for a transcription. */
function withDefaultTimeout(args: unknown): unknown {
    if (!isObject(args) || args.timeoutSeconds !== undefined) {
        return args;
    }

    return {
        ...args,
        timeoutSeconds: TRANSCRIBER_DEFAULT_TIMEOUT_SECONDS,
    };
}

function createUpload({
    uploads, mcpDomain, args,
}: { uploads: Pick<UploadStore, 'create'>; mcpDomain: string; args: unknown }) {
    readToolArguments(args, TRANSCRIBER_COMMAND_ARGUMENTS.create_upload);

    const {
        uploadId, uploadToken, expiresAt,
    } = uploads.create();
    const uploadUrl = `https://${mcpDomain}${TRANSCRIBER_UPLOADS_PATH}/${uploadId}`;

    return Promise.resolve({
        uploadId,
        uploadUrl,
        uploadToken,
        expiresAt,
        maxBytes: TRANSCRIBER_MAX_FILE_BYTES,
        command: `curl --fail-with-body --upload-file <path-of-the-file> -H 'Authorization: Bearer ${uploadToken}' '${uploadUrl}'`,
    });
}

/**
 * Queues a transcription. An uploaded file is claimed now, not when the transcription starts, so
 * that the upload TTL cannot remove it while the transcription waits in the queue. A retry with
 * the same `requestId` passes the claim, and the operation manager returns the first operation.
 */
async function launchTranscription({
    service, uploads, body,
}: {
    service: { call: (name: string, input: unknown) => Promise<Record<string, unknown>> };
    uploads: Pick<UploadStore, 'claim' | 'release'>;
    body: unknown;
}) {
    const args = withDefaultTimeout(body);
    const toolArguments = readToolArguments(args, [
        ...TRANSCRIBER_COMMAND_ARGUMENTS.transcribe,
        ...MANAGED_ARGUMENT_KEYS,
    ]);
    const { executionPolicy } = toolArguments;

    // Parallel runs would bypass the queue: the disk and memory hold one running transcription.
    if (executionPolicy !== undefined && executionPolicy !== 'queued') {
        throw invalidArguments('Transcriptions always run one at a time; omit executionPolicy');
    }

    const transcribeArguments = domainArguments(toolArguments);
    const { source } = parseTranscribeArguments(transcribeArguments);
    const requestId = isString(toolArguments.requestId) ? toolArguments.requestId : undefined;
    const claimedUploadId = source.kind === 'upload' && uploads.claim({
        uploadId: source.uploadId,
        requestId,
    }) === 'claimed'
        ? source.uploadId
        : undefined;

    try {
        return await service.call('transcribe', args);
    } catch (error) {
        if (claimedUploadId !== undefined) {
            uploads.release(claimedUploadId);
        }

        throw error;
    }
}

/** Only for the mTLS scope of `TOOL_CALLERS`. */
export function registerToolRoutes(
    server: Pick<FastifyInstance, 'addHook' | 'post'>,
    {
        config, mcpDomain, logger,
    }: {
        config: TranscriberConfig;
        mcpDomain: string;
        logger: FastifyBaseLogger;
    }
): void {
    // One queued transcription at a time: the disk budget holds the files of one, and all of them
    // share the free Gemini limit.
    const service = createManagedToolService({
        backend: 'transcriber',
        logger,
        config,
        tools: { transcribe: transcribeTool },
        argumentKeys: (name) => TRANSCRIBER_COMMAND_ARGUMENTS[name],
    });

    server.addHook('onClose', () => service.close());

    const { uploads } = config;

    server.post<{ Params: { tool: string }; Body: unknown }>(`${TRANSCRIBER_TOOLS_PATH}/:tool`, async (request, reply) => {
        const { tool: name } = request.params;
        const run = () => {
            // Outside the operation queue: an upload must not wait for a running transcription.
            if (name === 'create_upload') {
                return createUpload({
                    uploads,
                    mcpDomain,
                    args: request.body,
                });
            }

            if (name === 'transcribe') {
                return launchTranscription({
                    service,
                    uploads,
                    body: request.body,
                });
            }

            return service.call(name, request.body);
        };
        const { statusCode, body } = await runToolCall({
            name,
            logger,
            run,
        });

        return reply.code(statusCode).send(body);
    });
}
