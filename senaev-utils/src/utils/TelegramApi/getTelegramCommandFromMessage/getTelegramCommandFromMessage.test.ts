import {
    describe,
    expect,
    it,
} from 'vitest';

import { getTelegramCommandFromMessage } from './getTelegramCommandFromMessage';

describe('getTelegramCommandFromMessage', () => {
    it('should return undefined for empty text', () => {
        const telegramCommandFromMessage = getTelegramCommandFromMessage('');

        expect(telegramCommandFromMessage).toBeUndefined();
    });

    it('should return undefined for text without a telegram command', () => {
        const telegramCommandFromMessage = getTelegramCommandFromMessage('hello world');

        expect(telegramCommandFromMessage).toBeUndefined();
    });

    it('should return undefined when slash is not followed by command name', () => {
        const telegramCommandFromMessage = getTelegramCommandFromMessage('/');

        expect(telegramCommandFromMessage).toBeUndefined();
    });

    it('should parse a command without bot name or argument', () => {
        const telegramCommandFromMessage = getTelegramCommandFromMessage('/start');

        expect(telegramCommandFromMessage).toEqual({
            botName: undefined,
            commandArgument: '',
            commandName: 'start',
        });
    });

    it('should parse a command with bot name', () => {
        const telegramCommandFromMessage = getTelegramCommandFromMessage('/start@test_bot');

        expect(telegramCommandFromMessage).toEqual({
            botName: 'test_bot',
            commandArgument: '',
            commandName: 'start',
        });
    });

    it('should parse a command argument and trim surrounding whitespace', () => {
        const telegramCommandFromMessage = getTelegramCommandFromMessage('/echo   hello world   ');

        expect(telegramCommandFromMessage).toEqual({
            botName: undefined,
            commandArgument: 'hello world',
            commandName: 'echo',
        });
    });

    it('should parse a command with bot name and multiline argument', () => {
        const telegramCommandFromMessage = getTelegramCommandFromMessage('/echo@test_bot\nhello world');

        expect(telegramCommandFromMessage).toEqual({
            botName: 'test_bot',
            commandArgument: 'hello world',
            commandName: 'echo',
        });
    });

    it('should allow digits and underscores in command and bot names', () => {
        const telegramCommandFromMessage = getTelegramCommandFromMessage('/command_123@bot_456 arg');

        expect(telegramCommandFromMessage).toEqual({
            botName: 'bot_456',
            commandArgument: 'arg',
            commandName: 'command_123',
        });
    });

    it('should return undefined when command is not at the start of the message', () => {
        const telegramCommandFromMessage = getTelegramCommandFromMessage('text /start');

        expect(telegramCommandFromMessage).toBeUndefined();
    });

    it('should return undefined when command is followed by a non-whitespace character', () => {
        const telegramCommandFromMessage = getTelegramCommandFromMessage('/start!');

        expect(telegramCommandFromMessage).toBeUndefined();
    });
});
