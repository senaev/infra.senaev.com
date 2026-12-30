import {
    createManagedToolDescription, MANAGED_TOOL_PROPERTIES, OPERATION_TOOL_DEFINITIONS,
} from '../operations/operationToolDefinitions';
import { CHATGPT_FILE_PARAMETER_SCHEMA } from '../toolServer/chatGptFileParameter';
import type { ToolDefinition } from '../toolServer/toolDefinition';
import { SECONDS_IN_HOUR, SECONDS_IN_MINUTE } from '../types/Time/const';

import {
    TRANSCRIBER_DEFAULT_TIMEOUT_SECONDS,
    TRANSCRIBER_MAX_AUDIO_SECONDS,
    TRANSCRIBER_MAX_FILE_BYTES,
    TRANSCRIBER_MAX_SPEAKERS,
    TRANSCRIBER_UPLOAD_TTL_SECONDS,
    type TranscriberCommandName,
} from './transcriberContract';

/** Every MCP tool name is this prefix followed by the transcriber tool name. */
export const TRANSCRIBER_TOOL_PREFIX = 'transcriber-';

const MAX_FILE_MIB = TRANSCRIBER_MAX_FILE_BYTES / (1024 * 1024);
const MAX_AUDIO_HOURS = TRANSCRIBER_MAX_AUDIO_SECONDS / SECONDS_IN_HOUR;
const UPLOAD_TTL_MINUTES = TRANSCRIBER_UPLOAD_TTL_SECONDS / SECONDS_IN_MINUTE;

const TRANSCRIBER_TOOL_DEFINITIONS: Record<TranscriberCommandName, ToolDefinition> = {
    create_upload: {
        title: 'Create an upload URL for an audio file',
        description: [
            'Use it for a file on your local disk; for a file attached in ChatGPT, pass it as "file" to transcribe instead.',
            `Returns uploadId, uploadUrl, uploadToken and a ready curl command that uploads one file of up to ${MAX_FILE_MIB} MiB with HTTP PUT.`,
            `The upload must start and transcribe must be called within ${UPLOAD_TTL_MINUTES} minutes. Each uploadId takes one upload and one transcription.`,
            'Run the command in your shell, then call transcribe with the uploadId.',
        ].join(' '),
        inputSchema: {
            type: 'object',
            properties: {},
            additionalProperties: false,
        },
        annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: false,
        },
    },
    transcribe: {
        title: 'Transcribe a recording as a dialogue',
        description: [
            `Transcribes the speech of an audio or video file of up to ${MAX_AUDIO_HOURS} hours as a dialogue with speaker labels.`,
            'Pass exactly one of uploadId (from create_upload) or file (a file attached in ChatGPT).',
            'The result has transcript, one turn per line: "[hh:mm:ss] Speaker 1: text". Speaker numbers follow the order in which the voices first speak; they come from voice similarity, so they are not names.',
            'Also returns speakerCount, durationSeconds and language.',
            'It takes about a tenth of the audio length, plus waits for the free speech-to-text limit of about 2 hours of audio per hour: about 10 minutes for a 1-hour recording.',
            'Usually returns an operation handle at once: poll transcriber-operation_status, then read transcriber-operation_result. Its logs show the progress.',
            createManagedToolDescription({
                prefix: TRANSCRIBER_TOOL_PREFIX,
                allowsParallel: false,
                defaultTimeoutSeconds: TRANSCRIBER_DEFAULT_TIMEOUT_SECONDS,
            }),
        ].join(' '),
        inputSchema: {
            type: 'object',
            properties: {
                uploadId: {
                    type: 'string',
                    description: 'The uploadId from create_upload, after the upload finished.',
                },
                file: CHATGPT_FILE_PARAMETER_SCHEMA,
                speakerCount: {
                    type: 'integer',
                    minimum: 1,
                    maximum: TRANSCRIBER_MAX_SPEAKERS,
                    description: 'The number of speakers when known. It makes the speaker labels more accurate. Omit it to detect the number.',
                },
                language: {
                    type: 'string',
                    pattern: '^[a-z]{2}$',
                    description: 'ISO 639-1 code of the spoken language, such as "en". Omit it to detect the language.',
                },
                // No executionPolicy: transcriptions always run one at a time, as the disk and
                // memory of the service hold only one running transcription.
                timeoutSeconds: {
                    ...MANAGED_TOOL_PROPERTIES.timeoutSeconds,
                    description: `Execution timeout in seconds, excluding queue waiting. Default: ${TRANSCRIBER_DEFAULT_TIMEOUT_SECONDS}.`,
                },
                requestId: MANAGED_TOOL_PROPERTIES.requestId,
            },
            additionalProperties: false,
        },
        _meta: { 'openai/fileParams': ['file'] },
        annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: true,
        },
    },
};

export const TRANSCRIBER_MCP_TOOL_DEFINITIONS = {
    ...TRANSCRIBER_TOOL_DEFINITIONS,
    ...OPERATION_TOOL_DEFINITIONS,
};
