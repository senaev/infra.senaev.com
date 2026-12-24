import {
    afterEach, describe, expect, it, vi,
} from 'vitest';

import { createTestVault, type TestVault } from '../../vault-tools/createTestVault.test-util';

import { resolveImageEmbeds } from './resolveImageEmbeds';

vi.mock('../../logger', () => {
    return {
        logger: {
            info: vi.fn(),
            warn: vi.fn(),
        },
    };
});

let vault: TestVault | undefined;

afterEach(async () => {
    await vault?.remove();
    vault = undefined;
});

describe('resolveImageEmbeds', () => {
    it('replaces each embed in place and lists every image once', async () => {
        vault = await createTestVault({
            'images/cat.png': 'cat',
            'images/deep/dog.jpg': 'dog',
        });

        const result = await resolveImageEmbeds(
            vault.config.files,
            'One ![[cat.png|300]], two ![[deep/dog.jpg]], again ![[cat.png]].'
        );

        expect(result).toEqual({
            markdown: 'One ![](tg://photo?id=img0), two ![](tg://photo?id=img1), again ![](tg://photo?id=img0).',
            media: [
                {
                    id: 'img0',
                    path: 'images/cat.png',
                },
                {
                    id: 'img1',
                    path: 'images/deep/dog.jpg',
                },
            ],
        });
    });

    it('resolves a sized image in a table, and leaves embeds in code alone', async () => {
        vault = await createTestVault({ 'cat.png': 'cat' });

        const { markdown, media } = await resolveImageEmbeds(
            vault.config.files,
            '| Cat |\n| --- |\n| ![[cat.png\\|300]] |\n\nWrite `![[cat.png]]`.'
        );

        expect(markdown).toBe('| Cat |\n| --- |\n| ![](tg://photo?id=img0) |\n\nWrite `![[cat.png]]`.');
        expect(media).toHaveLength(1);
    });

    it('marks the embeds that cannot be sent', async () => {
        vault = await createTestVault({
            '.trash/deleted.png': 'deleted',
            'moving.gif': 'moving',
        });

        const { markdown, media } = await resolveImageEmbeds(
            vault.config.files,
            '![[deleted.png]] ![[moving.gif]] ![[Other note]]'
        );

        expect(markdown).toBe('❌BROKEN_EMBED❌(deleted.png)❌ ❌BROKEN_EMBED❌(moving.gif)❌ ❌BROKEN_EMBED❌(Other note)❌');
        expect(media).toEqual([]);
    });
});
