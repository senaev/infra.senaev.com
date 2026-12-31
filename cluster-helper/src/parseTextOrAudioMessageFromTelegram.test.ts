import { TelegramMessage } from 'senaev-utils/src/utils/TelegramApi/types';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';
import {
    beforeEach, describe, expect, it, vi,
} from 'vitest';

import { parseTextOrAudioMessageFromTelegram } from './parseTextOrAudioMessageFromTelegram';
import { transcribeAudioFile } from './transcribeAudioFile';

vi.mock('./transcribeAudioFile', () => {
    return { transcribeAudioFile: vi.fn() };
});

function buildMessage(overrides: JsonObject = {}): TelegramMessage {
    return {
        message_id: 1,
        date: 0,
        chat: {
            id: 1,
            type: 'private',
        },
        ...overrides,
    } as unknown as TelegramMessage;
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe('parseTextOrAudioMessageFromTelegram', () => {
    it('returns the text of a text message without transcribing anything', async () => {
        const message = buildMessage({ text: 'buy milk' });
        const result = await parseTextOrAudioMessageFromTelegram(message);

        expect(result).toBe('buy milk');
        expect(transcribeAudioFile).not.toHaveBeenCalled();
    });

    it('transcribes a voice message', async () => {
        vi.mocked(transcribeAudioFile).mockResolvedValue('spoken words');

        const message = buildMessage({
            voice: { file_id: 'voice-1' },
        });
        const result = await parseTextOrAudioMessageFromTelegram(message);

        expect(transcribeAudioFile).toHaveBeenCalledWith('voice-1');
        expect(result).toBe('spoken words');
    });

    it('transcribes an audio message', async () => {
        vi.mocked(transcribeAudioFile).mockResolvedValue('a song');

        const message = buildMessage({
            audio: { file_id: 'audio-1' },
        });
        const result = await parseTextOrAudioMessageFromTelegram(message);

        expect(transcribeAudioFile).toHaveBeenCalledWith('audio-1');
        expect(result).toBe('a song');
    });

    it('prefers voice over audio when a message somehow carries both', async () => {
        vi.mocked(transcribeAudioFile).mockResolvedValue('');

        const message = buildMessage({
            voice: { file_id: 'voice-1' },
            audio: { file_id: 'audio-1' },
        });

        await parseTextOrAudioMessageFromTelegram(message);

        expect(transcribeAudioFile).toHaveBeenCalledWith('voice-1');
    });

    // Telegram sends plenty of updates this parser has no answer for — stickers, photos,
    // service messages. None of them should reach the transcription API.
    it('returns null for a message with neither text nor audio', async () => {
        const message = buildMessage({
            sticker: { file_id: 'sticker-1' },
        });
        const result = await parseTextOrAudioMessageFromTelegram(message);

        expect(result).toBeNull();
        expect(transcribeAudioFile).not.toHaveBeenCalled();
    });

    it('treats an empty text as absent and looks for audio instead', async () => {
        const message = buildMessage({ text: '' });
        const result = await parseTextOrAudioMessageFromTelegram(message);

        expect(result).toBeNull();
    });
});
