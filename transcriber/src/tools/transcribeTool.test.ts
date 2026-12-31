import {
    mkdir, readdir, rm, writeFile,
} from 'node:fs/promises';

import {
    beforeEach, describe, expect, it, vi,
} from 'vitest';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import { decodeToPcm, encodeChunk } from '../pipeline/audioFiles';
import { diarize } from '../pipeline/diarize';
import { transcribeWithGroq } from '../pipeline/transcribeWithGroq';
import { UploadStore } from '../uploads/uploadStore';

import { type TranscriberConfig, transcribeTool } from './transcribeTool';

vi.mock('../pipeline/audioFiles', () => {
    return {
        decodeToPcm: vi.fn(),
        encodeChunk: vi.fn(),
    };
});
vi.mock('../pipeline/diarize', () => {
    return { diarize: vi.fn() };
});
vi.mock('../pipeline/transcribeWithGroq', () => {
    return { transcribeWithGroq: vi.fn() };
});

const UPLOADS = '/work/uploads';
const TRANSCRIPTIONS = '/work/transcriptions';

let uploads: UploadStore;
let config: TranscriberConfig;

async function uploadFile(): Promise<string> {
    const { uploadId } = uploads.create();
    // The upload route is tested on its own; here the file is just put in place.
    const path = `${UPLOADS}/${uploadId}`;

    await writeFile(path, 'audio');
    vi.spyOn(uploads, 'take').mockReturnValueOnce(path);

    return uploadId;
}

/** The files left in the folders of the uploads and of the transcriptions. */
async function listWorkFiles(): Promise<string[]> {
    const uploaded = await readdir(UPLOADS);
    const transcribed = await readdir(TRANSCRIPTIONS);

    return [
        ...uploaded,
        ...transcribed,
    ];
}

beforeEach(async () => {
    // The pipeline mocks keep their calls between tests otherwise.
    vi.clearAllMocks();
    await rm('/work', {
        recursive: true,
        force: true,
    });
    await mkdir(UPLOADS, { recursive: true });
    await mkdir(TRANSCRIPTIONS, { recursive: true });
    uploads = new UploadStore({
        directory: UPLOADS,
        ttlMs: 60_000,
        maxBytes: 1000,
        maxStoredBytes: 2000,
    });
    config = {
        uploads,
        workDirectory: TRANSCRIPTIONS,
        groqApiKey: 'test-key',
        diarization: {
            modelsDirectory: '/models',
            threads: 2,
        },
    };
    vi.mocked(decodeToPcm).mockResolvedValue(30);
    vi.mocked(diarize).mockResolvedValue([
        {
            start: 0,
            end: 2,
            speaker: 7,
        },
        {
            start: 3,
            end: 5,
            speaker: 3,
        },
    ]);
    const ogg = Buffer.from('ogg', 'utf8');

    vi.mocked(encodeChunk).mockResolvedValue(ogg);
    vi.mocked(transcribeWithGroq).mockResolvedValue({
        language: 'english',
        segments: [
            {
                start: 0,
                end: 2,
                text: 'Hello there.',
            },
            {
                start: 3,
                end: 5,
                text: 'Hi!',
            },
        ],
        words: [
            {
                start: 0,
                end: 1,
                text: 'Hello',
            },
            {
                start: 1,
                end: 2,
                text: 'there',
            },
            {
                start: 3,
                end: 5,
                text: 'Hi',
            },
        ],
    });
});

describe('transcribeTool', () => {
    it('transcribes an upload as a dialogue and removes all its files', async () => {
        const uploadId = await uploadFile();
        const execution = createCommandExecution();
        const result = await transcribeTool(config, {
            uploadId,
            speakerCount: 2,
        }, execution);

        expect(result).toEqual({
            transcript: '[00:00:00] Speaker 1: Hello there.\n[00:00:03] Speaker 2: Hi!',
            speakerCount: 2,
            durationSeconds: 30,
            language: 'english',
        });

        const diarizeCall = vi.mocked(diarize).mock.calls[0]?.[0];
        const files = await listWorkFiles();

        expect(diarizeCall).toMatchObject({ speakerCount: 2 });
        expect(files).toEqual([]);
    });

    it('refuses a recording longer than the limit and still removes its files', async () => {
        vi.mocked(decodeToPcm).mockResolvedValue(3 * 60 * 60 + 1);

        const uploadId = await uploadFile();
        const execution = createCommandExecution();
        const result = transcribeTool(config, { uploadId }, execution);

        await expect(result).rejects.toMatchObject({ code: 'invalid_arguments' });

        const files = await listWorkFiles();

        expect(files).toEqual([]);
    });

    it.each([
        [
            'no source',
            {},
        ],
        [
            'two sources',
            {
                uploadId: 'a',
                file: {
                    download_url: 'https://files.oaiusercontent.com/a',
                    file_id: 'b',
                },
            },
        ],
        [
            'a file outside OpenAI storage',
            {
                file: {
                    download_url: 'https://example.com/a',
                    file_id: 'b',
                },
            },
        ],
        [
            'an invalid language',
            {
                uploadId: 'a',
                language: 'English',
            },
        ],
    ])('refuses %s', async (_name, args) => {
        const execution = createCommandExecution();
        const result = transcribeTool(config, args, execution);

        await expect(result).rejects.toMatchObject({ code: 'invalid_arguments' });
        expect(decodeToPcm).not.toHaveBeenCalled();
    });
});
