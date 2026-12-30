import {
    beforeEach, describe, expect, it, vi,
} from 'vitest';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import { diarize } from './diarize';
import { runProcess } from './runProcess';

vi.mock('./runProcess', () => {
    return { runProcess: vi.fn() };
});

const CONFIG = {
    modelsDirectory: '/models',
    threads: 4,
};

beforeEach(() => {
    vi.mocked(runProcess).mockReset();
});

function run(speakerCount: number | undefined) {
    return diarize({
        pcm: '/work/audio.pcm',
        speakerCount,
        config: CONFIG,
        execution: createCommandExecution(),
    });
}

describe('diarize', () => {
    it('runs the script in its own Node process with the models and the speaker count', async () => {
        const segments = [
            {
                start: 0.5,
                end: 2,
                speaker: 0,
            },
        ];

        const json = JSON.stringify(segments);
        const stdout = Buffer.from(json, 'utf8');

        vi.mocked(runProcess).mockResolvedValue(stdout);

        const result = await run(3);

        expect(result).toEqual(segments);

        const call = vi.mocked(runProcess).mock.calls[0]?.[0];
        const parametersJson = call?.args.at(-1) ?? '';
        const parameters: unknown = JSON.parse(parametersJson);

        expect(call?.file).toBe(process.execPath);
        expect(call?.args[0]).toBe('-e');
        expect(parameters).toMatchObject({
            pcm: '/work/audio.pcm',
            segmentationModel: '/models/sherpa-onnx-pyannote-segmentation-3-0/model.onnx',
            threads: 4,
            speakerCount: 3,
        });
    });

    it('asks to detect the number of speakers when it is not known', async () => {
        const stdout = Buffer.from('[]', 'utf8');

        vi.mocked(runProcess).mockResolvedValue(stdout);

        await run(undefined);

        const parametersJson = vi.mocked(runProcess).mock.calls[0]?.[0].args.at(-1) ?? '';
        const parameters: unknown = JSON.parse(parametersJson);

        expect(parameters).toMatchObject({ speakerCount: -1 });
    });

    it('refuses an invalid result', async () => {
        const stdout = Buffer.from('[{"start":"0"}]', 'utf8');

        vi.mocked(runProcess).mockResolvedValue(stdout);

        const result = run(undefined);

        await expect(result).rejects.toThrow('Speaker separation returned an invalid result');
    });
});
