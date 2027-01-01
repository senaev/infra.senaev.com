import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import { isFiniteNumber } from 'senaev-utils/src/types/Number/FiniteNumber';
import type { AbsolutePath } from 'senaev-utils/src/types/Path/AbsolutePath';
import type { Seconds } from 'senaev-utils/src/types/Time/Seconds';

import { runProcess } from './runProcess';
import type { TimeRange } from './timedText';

const FFMPEG_ARGUMENTS = [
    '-nostdin',
    '-hide_banner',
    '-loglevel',
    'error',
];
// Mono Opus at 32 kbit/s: 3.6 MB per 15-minute part, sent inline in the Gemini request.
const OPUS_ARGUMENTS = [
    '-ac',
    '1',
    '-c:a',
    'libopus',
    '-b:a',
    '32k',
    '-f',
    'ogg',
];
// Far above a 15-minute part, and below the 20 MB that Gemini takes inline in one request.
const MAX_PART_BYTES: Bytes = 15 * 1000 * 1000;
const MAX_DURATION_OUTPUT_BYTES: Bytes = 1000;

/**
 * Converts the first audio stream of any audio or video file into Ogg Opus, at most `maxSeconds`
 * of it. Returns the length of the converted audio in seconds: the Ogg file knows it exactly,
 * while an input such as a browser recording may not.
 */
export async function convertToOpus({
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
            ...OPUS_ARGUMENTS,
            output,
        ],
        execution,
        maxStdoutBytes: 0,
    });

    const stdout = await runProcess({
        name: 'ffprobe',
        file: 'ffprobe',
        args: [
            '-v',
            'error',
            '-show_entries',
            'format=duration',
            '-of',
            'csv=p=0',
            output,
        ],
        execution,
        maxStdoutBytes: MAX_DURATION_OUTPUT_BYTES,
    });
    const text = stdout.toString('utf8').trim();
    const seconds = Number(text);

    if (!isFiniteNumber(seconds)) {
        throw new CommandError('command_failed', 'ffprobe returned no duration');
    }

    return seconds;
}

/**
 * One part of the converted audio, encoded again so that it starts exactly at `range.start`: a
 * copied Ogg stream can only start at a page, up to a second away.
 */
export function cutPart({
    audio, range, execution,
}: {
    audio: AbsolutePath;
    range: TimeRange;
    execution: CommandExecution;
}): Promise<Buffer> {
    return runProcess({
        name: 'ffmpeg',
        file: 'ffmpeg',
        args: [
            ...FFMPEG_ARGUMENTS,
            '-ss',
            range.start.toFixed(3),
            '-t',
            (range.end - range.start).toFixed(3),
            '-i',
            audio,
            ...OPUS_ARGUMENTS,
            'pipe:1',
        ],
        execution,
        maxStdoutBytes: MAX_PART_BYTES,
    });
}
