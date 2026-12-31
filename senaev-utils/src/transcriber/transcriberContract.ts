import type { Bytes } from '../types/Bytes/Bytes';
import { SECONDS_IN_HOUR } from '../types/Time/const';
import type { Seconds } from '../types/Time/Seconds';

// The transcriber service: cluster-helper forwards each MCP tool to `POST /tools/<name>`, and
// Traefik forwards the uploads from mcp.senaev.com to `PUT <TRANSCRIBER_UPLOADS_PATH>/<uploadId>`
// unchanged, so this path is both the public one and the route of the service.

export const TRANSCRIBER_TOOLS_PATH = '/tools';
export const TRANSCRIBER_UPLOADS_PATH = '/transcriber/uploads';

export const TRANSCRIBER_MAX_FILE_BYTES: Bytes = 500 * 1024 * 1024;
export const TRANSCRIBER_MAX_AUDIO_SECONDS: Seconds = 3 * SECONDS_IN_HOUR;
export const TRANSCRIBER_UPLOAD_TTL_SECONDS: Seconds = SECONDS_IN_HOUR;
export const TRANSCRIBER_MAX_SPEAKERS = 20;
/** Decoding, speaker separation and waits for the Groq free-tier limit of 2 hours of audio per hour. */
export const TRANSCRIBER_DEFAULT_TIMEOUT_SECONDS: Seconds = 3 * SECONDS_IN_HOUR;

/** Domain argument contracts; independent of transport and execution policy. */
export const TRANSCRIBER_COMMAND_ARGUMENTS = {
    create_upload: [],
    transcribe: [
        'uploadId',
        'file',
        'speakerCount',
        'language',
    ],
} as const;

export type TranscriberCommandName = keyof typeof TRANSCRIBER_COMMAND_ARGUMENTS;

/** The reply of the upload route, `PUT <TRANSCRIBER_UPLOADS_PATH>/<uploadId>`. */
export type TranscriberUploadReply =
    | { status: 'ok'; uploadId: string; size: Bytes }
    | { status: 'error'; code: string; message: string };
