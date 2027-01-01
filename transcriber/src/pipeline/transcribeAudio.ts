import { join } from 'node:path';

import { CommandError, invalidArguments } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { TRANSCRIBER_MAX_AUDIO_SECONDS } from 'senaev-utils/src/transcriber/transcriberContract';
import type { ISOLang } from 'senaev-utils/src/types/ISOLang';
import type { AbsolutePath } from 'senaev-utils/src/types/Path/AbsolutePath';
import type { Seconds } from 'senaev-utils/src/types/Time/Seconds';

import { convertToOpus, cutPart } from './audioFiles';
import { formatDialogue, groupTurns } from './buildDialogue';
import { joinParts, planParts } from './joinParts';
import type { TimeRange } from './timedText';
import { type SpeakerWord, transcribeWithGemini } from './transcribeWithGemini';

const MIN_AUDIO_SECONDS: Seconds = 0.5;

export type TranscriptionConfig = {
    geminiApiKey: string;
};

export type Transcription = {
    transcript: string;
    speakerCount: number;
    durationSeconds: Seconds;
};

/**
 * Converts the file to Opus, transcribes it with Gemini in overlapping parts, each with its voices, and
 * joins the parts into a dialogue. Writes its files into `workDirectory`, which the caller
 * removes. The operation logs show the progress.
 */
export async function transcribeAudio({
    input, workDirectory, language, config, execution,
}: {
    input: AbsolutePath;
    workDirectory: AbsolutePath;
    /** `undefined` to let Gemini detect the language. */
    language: ISOLang | undefined;
    config: TranscriptionConfig;
    execution: CommandExecution;
}): Promise<Transcription> {
    const audio = join(workDirectory, 'audio.ogg');

    execution.log('stdout', 'Converting the audio\n');
    // One second more than allowed: only a longer recording fills it. The Ogg length also counts
    // the few milliseconds of the Opus pre-skip, so a recording of exactly the limit stays below.
    const convertedSeconds: Seconds = TRANSCRIBER_MAX_AUDIO_SECONDS + 1;
    const durationSeconds = await convertToOpus({
        input,
        output: audio,
        maxSeconds: convertedSeconds,
        execution,
    });

    if (durationSeconds >= convertedSeconds) {
        throw invalidArguments(`The recording is longer than ${TRANSCRIBER_MAX_AUDIO_SECONDS / 3600} hours`);
    }

    if (durationSeconds < MIN_AUDIO_SECONDS) {
        throw new CommandError('command_failed', 'The file has no audio to transcribe');
    }

    const ranges = planParts(durationSeconds);
    const parts: Array<{ range: TimeRange; words: SpeakerWord[] }> = [];

    execution.log('stdout', `Transcribing ${Math.round(durationSeconds)} s of audio in ${ranges.length} part(s)\n`);

    for (const [
        index,
        range,
    ] of ranges.entries()) {
        const part = await cutPart({
            audio,
            range,
            execution,
        });
        const words = await transcribeWithGemini({
            audio: part,
            language,
            apiKey: config.geminiApiKey,
            execution,
        });

        parts.push({
            range,
            words,
        });
        execution.log('stdout', `Transcribed part ${index + 1} of ${ranges.length}\n`);
    }

    const words = joinParts(parts);
    const turns = groupTurns(words);

    return {
        transcript: formatDialogue(turns),
        speakerCount: new Set(words.map(({ speaker }) => speaker)).size,
        durationSeconds: Math.round(durationSeconds),
    };
}
