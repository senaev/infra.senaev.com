import { randomUUID } from 'node:crypto';
import {
    mkdir, open, rm,
} from 'node:fs/promises';
import { join } from 'node:path';

import { invalidArguments } from 'senaev-utils/src/commands/CommandError';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { downloadChatGptFile } from 'senaev-utils/src/files/downloadChatGptFile';
import { createCommandAdapter } from 'senaev-utils/src/toolServer/createCommandAdapter';
import { type ChatGptFile, readChatGptFile } from 'senaev-utils/src/toolServer/readChatGptFile';
import {
    optionalInteger, optionalString, readToolArguments,
} from 'senaev-utils/src/toolServer/toolArguments';
import {
    TRANSCRIBER_COMMAND_ARGUMENTS, TRANSCRIBER_MAX_FILE_BYTES, TRANSCRIBER_MAX_SPEAKERS,
} from 'senaev-utils/src/transcriber/transcriberContract';
import type { ISOLang } from 'senaev-utils/src/types/ISOLang';
import type { AbsolutePath } from 'senaev-utils/src/types/Path/AbsolutePath';
import type { Milliseconds } from 'senaev-utils/src/types/Time/Milliseconds';

import { transcribeAudio, type TranscriptionConfig } from '../pipeline/transcribeAudio';
import type { UploadStore } from '../uploads/uploadStore';

const CHATGPT_DOWNLOAD_TIMEOUT_MS: Milliseconds = 10 * 60 * 1000;
const LOWERCASE_LETTERS = 'abcdefghijklmnopqrstuvwxyz';

export type TranscriberConfig = TranscriptionConfig & {
    uploads: Pick<UploadStore, 'take' | 'forgetFile'>;
    /** Each transcription works in a folder of its own here. */
    workDirectory: AbsolutePath;
};

type Source =
    | { kind: 'upload'; uploadId: string }
    | { kind: 'chatgpt'; file: ChatGptFile };

function readLanguage(value: string | undefined): ISOLang | undefined {
    if (value === undefined) {
        return undefined;
    }

    if (value.length !== 2 || [...value].some((character) => !LOWERCASE_LETTERS.includes(character))) {
        throw invalidArguments('"language" must be an ISO 639-1 code of two lowercase letters, such as "en"');
    }

    return value;
}

/** Also run when the transcription is queued, to claim its upload before it waits for its turn. */
export function parseTranscribeArguments(input: unknown) {
    const args = readToolArguments(input, TRANSCRIBER_COMMAND_ARGUMENTS.transcribe);
    const uploadId = optionalString(args, 'uploadId', 64);
    const hasFile = args.file !== undefined && args.file !== null;

    if ((uploadId === undefined) === !hasFile) {
        throw invalidArguments('Pass exactly one of "uploadId" and "file"');
    }

    const source: Source = uploadId === undefined
        ? {
            kind: 'chatgpt',
            file: readChatGptFile(args.file),
        }
        : {
            kind: 'upload',
            uploadId,
        };

    const language = optionalString(args, 'language');

    return {
        source,
        speakerCount: optionalInteger(args, 'speakerCount', {
            min: 1,
            max: TRANSCRIBER_MAX_SPEAKERS,
        }),
        language: readLanguage(language),
    };
}

type Input = ReturnType<typeof parseTranscribeArguments>;

/** Streams a ChatGPT file into `target`, a new file: up to 500 MiB never fits in memory. */
async function downloadToFile({
    url, target, execution,
}: {
    url: string;
    target: AbsolutePath;
    execution: CommandExecution;
}): Promise<void> {
    const handle = await open(target, 'wx');

    try {
        await downloadChatGptFile({
            url,
            execution,
            maxBytes: TRANSCRIBER_MAX_FILE_BYTES,
            timeoutMs: CHATGPT_DOWNLOAD_TIMEOUT_MS,
            onChunk: (chunk) => handle.writeFile(chunk),
        });
    } finally {
        await handle.close();
    }
}

async function transcribe({
    config, input: {
        source, speakerCount, language,
    }, execution,
}: {
    config: TranscriberConfig;
    input: Input;
    execution: CommandExecution;
}) {
    const folderName = randomUUID();
    const workDirectory = join(config.workDirectory, folderName);
    // From here on this transcription owns the uploaded file and removes it at the end.
    const uploadId = source.kind === 'upload' ? source.uploadId : undefined;
    const uploaded = uploadId === undefined ? undefined : config.uploads.take(uploadId);
    const input = uploaded ?? join(workDirectory, 'input');

    try {
        await mkdir(workDirectory, { recursive: true });

        if (source.kind === 'chatgpt') {
            execution.log('stdout', 'Downloading the file from ChatGPT\n');
            await downloadToFile({
                url: source.file.downloadUrl,
                target: input,
                execution,
            });
        }

        return await transcribeAudio({
            input,
            workDirectory,
            speakerCount,
            language,
            config,
            execution,
        });
    } finally {
        await rm(workDirectory, {
            recursive: true,
            force: true,
        });
        if (uploadId !== undefined && uploaded !== undefined) {
            await rm(uploaded, { force: true });
            config.uploads.forgetFile(uploadId);
        }
    }
}

// The shared command interface is positional; the adapter keeps it at the boundary.
export const transcribeTool = createCommandAdapter(parseTranscribeArguments, (config: TranscriberConfig, input: Input, execution) => transcribe({
    config,
    input,
    execution,
}));
