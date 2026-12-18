import { stat } from 'node:fs/promises';

import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import type { AbsolutePath } from 'senaev-utils/src/types/Path/AbsolutePath';
import type { Seconds } from 'senaev-utils/src/types/Time/Seconds';

import { runProcess } from './runProcess';
import type { TimeRange } from './timedText';

/** 16-bit mono at 16 kHz: what both the speaker separation models and Whisper take. */
export const PCM_SAMPLE_RATE = 16_000;
const PCM_BYTES_PER_SECOND: Bytes = PCM_SAMPLE_RATE * 2;
const PCM_FORMAT_ARGUMENTS = [
    '-f',
    's16le',
    '-ac',
    '1',
    '-ar',
    String(PCM_SAMPLE_RATE),
];
// Free-tier uploads to Groq are limited to 25 MB: 32 kbit/s Opus is 4.8 MB per 20 minutes.
const CHUNK_BITRATE = '32k';
const MAX_CHUNK_BYTES: Bytes = 25 * 1000 * 1000;
const FFMPEG_ARGUMENTS = [
    '-nostdin',
    '-hide_banner',
    '-loglevel',
    'error',
];

/**
 * Decodes the first audio stream of any audio or video file into raw PCM, at most `maxSeconds`
 * of it. Returns the length of the decoded audio in seconds.
 */
export async function decodeToPcm({
    input, output, maxSeconds, execution,
}: {
    input: AbsolutePath;
    output: AbsolutePath;
    maxSeconds: Seconds;
    execution: CommandExecution;
}): Promise<Seconds> {
    await runProcess({
        name: 'ffmpeg',
        file: 'ffmpeg',
        args: [
            ...FFMPEG_ARGUMENTS,
            '-i',
            input,
            '-map',
            '0:a:0',
            '-t',
            String(maxSeconds),
            ...PCM_FORMAT_ARGUMENTS,
            output,
        ],
        execution,
        maxStdoutBytes: 0,
    });

    const { size } = await stat(output);

    return size / PCM_BYTES_PER_SECOND;
}

/** One part of the decoded audio as Ogg Opus, for the speech-to-text API. */
export function encodeChunk({
    pcm, range, execution,
}: {
    pcm: AbsolutePath;
    range: TimeRange;
    execution: CommandExecution;
}): Promise<Buffer> {
    return runProcess({
        name: 'ffmpeg',
        file: 'ffmpeg',
        args: [
            ...FFMPEG_ARGUMENTS,
            ...PCM_FORMAT_ARGUMENTS,
            '-ss',
            range.start.toFixed(3),
            '-t',
            (range.end - range.start).toFixed(3),
            '-i',
            pcm,
            '-c:a',
            'libopus',
            '-b:a',
            CHUNK_BITRATE,
            '-f',
            'ogg',
            'pipe:1',
        ],
        execution,
        maxStdoutBytes: MAX_CHUNK_BYTES,
    });
}
