import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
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

import { type TranscriberConfig, transcribeTool } from '../tools/transcribeTool';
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

/** Only for the mTLS scope of `TOOL_CALLERS`. */
export function registerToolRoutes(
    server: Pick<FastifyInstance, 'addHook' | 'post'>,
    {
        config, uploads, mcpDomain, logger,
    }: {
        config: TranscriberConfig;
        uploads: Pick<UploadStore, 'create'>;
        mcpDomain: string;
        logger: FastifyBaseLogger;
    }
): void {
    // One queued transcription at a time: speaker separation takes the CPU of the node.
    const service = createManagedToolService({
        backend: 'transcriber',
        logger,
        config,
        tools: { transcribe: transcribeTool },
        argumentKeys: (name) => TRANSCRIBER_COMMAND_ARGUMENTS[name],
    });

    server.addHook('onClose', () => service.close());

    server.post<{ Params: { tool: string }; Body: unknown }>(`${TRANSCRIBER_TOOLS_PATH}/:tool`, async (request, reply) => {
        const { tool: name } = request.params;
        const { statusCode, body } = await runToolCall({
            name,
            logger,
            // Outside the operation queue: an upload must not wait for a running transcription.
            run: () => name === 'create_upload'
                ? createUpload({
                    uploads,
                    mcpDomain,
                    args: request.body,
                })
                : service.call(name, name === 'transcribe' ? withDefaultTimeout(request.body) : request.body),
        });

        return reply.code(statusCode).send(body);
    });
}
