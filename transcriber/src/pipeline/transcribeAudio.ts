import { join } from 'node:path';

import { CommandError, invalidArguments } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { TRANSCRIBER_MAX_AUDIO_SECONDS } from 'senaev-utils/src/transcriber/transcriberContract';
import type { ISOLang } from 'senaev-utils/src/types/ISOLang';
import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import type { AbsolutePath } from 'senaev-utils/src/types/Path/AbsolutePath';
import type { Seconds } from 'senaev-utils/src/types/Time/Seconds';

import { decodeToPcm, encodeChunk } from './audioFiles';
import { buildDialogue, formatDialogue } from './buildDialogue';
import { diarize, type DiarizationConfig } from './diarize';
import { planChunks } from './planChunks';
import { punctuatedWords } from './punctuatedWords';
import { shiftTimedText, type TimedText } from './timedText';
import { transcribeWithGroq } from './transcribeWithGroq';

const MAX_CHUNK_SECONDS: Seconds = 20 * 60;
const CUT_SEARCH_SECONDS: Seconds = 2 * 60;
const MIN_AUDIO_SECONDS: Seconds = 0.5;

export type TranscriptionConfig = {
    groqApiKey: string;
    diarization: DiarizationConfig;
};

export type Transcription = {
    transcript: string;
    speakerCount: number;
    durationSeconds: Seconds;
    language: string | undefined;
};

/**
 * Decodes the file, separates the speakers on the whole recording, transcribes it in parts with
 * Groq and joins both into a dialogue. Writes its files into `workDirectory`, which the caller
 * removes. The operation logs show the progress.
 */
export async function transcribeAudio({
    input, workDirectory, speakerCount, language, config, execution,
}: {
    input: AbsolutePath;
    workDirectory: AbsolutePath;
    speakerCount: PositiveInteger | undefined;
    /** `undefined` to let Whisper detect the language. */
    language: ISOLang | undefined;
    config: TranscriptionConfig;
    execution: CommandExecution;
}): Promise<Transcription> {
    const pcm = join(workDirectory, 'audio.pcm');

    execution.log('stdout', 'Decoding the audio\n');
    // One second more than allowed, to tell a longer recording from one of exactly the limit.
    const durationSeconds = await decodeToPcm({
        input,
        output: pcm,
        maxSeconds: TRANSCRIBER_MAX_AUDIO_SECONDS + 1,
        execution,
    });

    if (durationSeconds > TRANSCRIBER_MAX_AUDIO_SECONDS) {
        throw invalidArguments(`The recording is longer than ${TRANSCRIBER_MAX_AUDIO_SECONDS / 3600} hours`);
    }

    if (durationSeconds < MIN_AUDIO_SECONDS) {
        throw new CommandError('command_failed', 'The file has no audio to transcribe');
    }

    execution.log('stdout', `Separating the speakers in ${Math.round(durationSeconds)} s of audio\n`);
    const segments = await diarize({
        pcm,
        speakerCount,
        config: config.diarization,
        execution,
    });
    const chunks = planChunks({
        durationSeconds,
        speech: segments,
        maxChunkSeconds: MAX_CHUNK_SECONDS,
        searchSeconds: CUT_SEARCH_SECONDS,
    });
    const pieces: TimedText[] = [];
    let detectedLanguage: string | undefined;

    execution.log('stdout', `Found ${new Set(segments.map(({ speaker }) => speaker)).size} voices; transcribing ${chunks.length} part(s)\n`);

    for (const [
        index,
        range,
    ] of chunks.entries()) {
        const audio = await encodeChunk({
            pcm,
            range,
            execution,
        });
        const result = await transcribeWithGroq({
            audio,
            language,
            apiKey: config.groqApiKey,
            execution,
        });

        const words = punctuatedWords(result);
        const shiftedWords = shiftTimedText(words, range.start);

        detectedLanguage ??= result.language;
        pieces.push(...shiftedWords);
        execution.log('stdout', `Transcribed part ${index + 1} of ${chunks.length}\n`);
    }

    const turns = buildDialogue({
        pieces,
        segments,
    });

    return {
        transcript: formatDialogue(turns),
        speakerCount: new Set(turns.map(({ speaker }) => speaker)).size,
        durationSeconds: Math.round(durationSeconds),
        language: language ?? detectedLanguage,
    };
}
