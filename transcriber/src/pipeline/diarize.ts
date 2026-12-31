import { createRequire } from 'node:module';
import { join } from 'node:path';

import { CommandError } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type { Bytes } from 'senaev-utils/src/types/Bytes/Bytes';
import { isFiniteNumber } from 'senaev-utils/src/types/Number/FiniteNumber';
import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import type { AbsolutePath } from 'senaev-utils/src/types/Path/AbsolutePath';

import { runProcess } from './runProcess';
import type { SpeakerSegment } from './timedText';

// The models are downloaded into the image by the Dockerfile.
const SEGMENTATION_MODEL = 'sherpa-onnx-pyannote-segmentation-3-0/model.onnx';
const EMBEDDING_MODEL = '3dspeaker_speech_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx';
// A larger threshold makes fewer speakers. The sherpa-onnx default of 0.5 found 28 voices in a
// 36-minute recording of 2 people; 0.9 found the 2 and one 14-second extra, and the 2 stay apart
// up to at least 1.1. 0.9 leaves a margin for 2 similar voices.
const CLUSTERING_THRESHOLD = 0.9;
const MAX_OUTPUT_BYTES: Bytes = 64 * 1024 * 1024;

/**
 * Runs in its own Node process: the native diarization call blocks its thread for minutes, and
 * only a process can be killed in the middle of it when the operation is cancelled.
 */
const DIARIZATION_SCRIPT = `
const { readFileSync } = require('node:fs');
const parameters = JSON.parse(process.argv[1]);
const sherpa = require(parameters.module);
const pcm = readFileSync(parameters.pcm);
const samples = new Float32Array(pcm.length >> 1);
for (let index = 0; index < samples.length; index += 1) {
    samples[index] = pcm.readInt16LE(index * 2) / 32768;
}
const diarization = new sherpa.OfflineSpeakerDiarization({
    segmentation: { pyannote: { model: parameters.segmentationModel }, numThreads: parameters.threads },
    embedding: { model: parameters.embeddingModel, numThreads: parameters.threads },
    clustering: { numClusters: parameters.speakerCount, threshold: parameters.threshold },
    minDurationOn: 0.2,
    minDurationOff: 0.5,
});
const segments = diarization.process(samples).map(({ start, end, speaker }) => ({ start, end, speaker }));
process.stdout.write(JSON.stringify(segments));
`;

export type DiarizationConfig = {
    modelsDirectory: AbsolutePath;
    threads: PositiveInteger;
};

function isSpeakerSegment(value: unknown): value is SpeakerSegment {
    if (!isObject(value)) {
        return false;
    }

    return isFiniteNumber(value.start) && isFiniteNumber(value.end) && isFiniteNumber(value.speaker);
}

/** Who speaks when, from the raw 16 kHz PCM file of `decodeToPcm`. */
export async function diarize({
    pcm, speakerCount, config, execution,
}: {
    pcm: AbsolutePath;
    /** `undefined` to detect the number of speakers. */
    speakerCount: PositiveInteger | undefined;
    config: DiarizationConfig;
    execution: CommandExecution;
}): Promise<SpeakerSegment[]> {
    const parameters = {
        module: createRequire(__filename).resolve('sherpa-onnx-node'),
        pcm,
        segmentationModel: join(config.modelsDirectory, SEGMENTATION_MODEL),
        embeddingModel: join(config.modelsDirectory, EMBEDDING_MODEL),
        threads: config.threads,
        speakerCount: speakerCount ?? -1,
        threshold: CLUSTERING_THRESHOLD,
    };
    const stdout = await runProcess({
        name: 'Speaker separation',
        file: process.execPath,
        args: [
            '-e',
            DIARIZATION_SCRIPT,
            JSON.stringify(parameters),
        ],
        execution,
        maxStdoutBytes: MAX_OUTPUT_BYTES,
    });
    const output = stdout.toString('utf8');
    const segments: unknown = JSON.parse(output);

    if (!Array.isArray(segments) || !segments.every(isSpeakerSegment)) {
        throw new CommandError('command_failed', 'Speaker separation returned an invalid result');
    }

    return segments;
}
