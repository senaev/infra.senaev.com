import {
    describe, expect, it,
} from 'vitest';

import { createTestVaultStore } from '../../vault-store/createTestVaultStore.test-util';

import { renderNoteForTelegram } from './renderNoteForTelegram';

// These notes have no images, so the vault is never read.
const files = createTestVaultStore('/unused-vault').createFileManagerForSource('telegram');

describe('renderNoteForTelegram', () => {
    it('preserves lines within verses and paragraph spacing between verses', async () => {
        const note = [
            '---',
            'telegram-post-clone: https://t.me/c/123/4',
            '---',
            '# Song',
            '',
            'C Am F G',
            '',
            'First line',
            'Second line\t',
            '**Third line**',
            '',
            'Second verse',
            'Last line',
        ].join('\n');

        const { markdown } = await renderNoteForTelegram({
            files,
            content: note,
            aliases: [],
        });
        const expectedMarkdown = [
            '# 🪨 Song',
            '',
            'C Am F G',
            '',
            'First line  ',
            'Second line  ',
            '**Third line**',
            '',
            'Second verse  ',
            'Last line',
        ].join('\n');

        expect(markdown).toBe(expectedMarkdown);
    });

    it('preserves paragraph breaks around escaped autolinks', async () => {
        const note = [
            '# Song',
            '',
            'First',
            'www&#46;example.com',
            '`code on',
            'two lines`',
            'Existing\\',
            'www&#46;example.com',
            'Last',
        ].join('\n');

        const { markdown } = await renderNoteForTelegram({
            files,
            content: note,
            aliases: [],
        });
        const expectedMarkdown = [
            '# 🪨 Song',
            '',
            'First  ',
            'www&#46;example.com  ',
            '`code on',
            'two lines`  ',
            'Existing\\',
            'www&#46;example.com  ',
            'Last',
        ].join('\n');

        expect(markdown).toBe(expectedMarkdown);
    });

    it('keeps existing hard breaks and block structure around paragraph breaks', async () => {
        const note = [
            '# Song',
            '',
            'Existing  ',
            'Backslash\\',
            'Plain',
            'Last',
            '',
            '- First item',
            '  continued',
            '- Second item',
            '',
            '| Chord | Fingering |',
            '| --- | --- |',
            '| C | x32010 |',
            '',
            '~~~text',
            'C       Am',
            'Line below',
            '~~~',
            '',
            'Inline `code on',
            'two lines`',
            'Next line',
        ].join('\n');

        const { markdown } = await renderNoteForTelegram({
            files,
            content: note,
            aliases: [],
        });
        const expectedMarkdown = [
            '# 🪨 Song',
            '',
            'Existing  ',
            'Backslash\\',
            'Plain  ',
            'Last',
            '',
            '- First item  ',
            '  continued',
            '- Second item',
            '',
            '| Chord | Fingering |',
            '| --- | --- |',
            '| C | x32010 |',
            '',
            '~~~text',
            'C       Am',
            'Line below',
            '~~~',
            '',
            'Inline `code on',
            'two lines`  ',
            'Next line',
        ].join('\n');

        expect(markdown).toBe(expectedMarkdown);
    });
});
