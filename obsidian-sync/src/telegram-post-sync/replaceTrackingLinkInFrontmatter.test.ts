import { readFile } from 'node:fs/promises';

import { hashContent } from 'senaev-utils/src/files/contentHash';
import {
    afterEach, describe, expect, it, vi,
} from 'vitest';

import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';

import { replaceTrackingLinkInFrontmatter } from './replaceTrackingLinkInFrontmatter';

vi.mock('../logger', () => {
    return {
        logger: {
            info: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
        },
    };
});

const CHANNEL_LINK = 'https://t.me/c/1728968094';
const POST_LINK = 'https://t.me/c/1728968094/107';

let vault: TestVault | undefined;

afterEach(async () => {
    await vault?.remove();
    vault = undefined;
});

/** Replaces CHANNEL_LINK in a note with these lines and returns the lines of the new note. */
async function rewrite(lines: string[]): Promise<string[]> {
    vault = await createTestVault({ 'note.md': lines.join('\n') });

    await replaceTrackingLinkInFrontmatter({
        files: vault.config.files,
        relativePath: 'note.md',
        originalLink: CHANNEL_LINK,
        postLink: POST_LINK,
    });

    const notePath = vault.path('note.md');
    const text = await readFile(notePath, 'utf8');

    return text.split('\n');
}

describe('replaceTrackingLinkInFrontmatter', () => {
    it('rewrites a scalar value', async () => {
        const result = await rewrite([
            '---',
            `telegram-post-clone: ${CHANNEL_LINK}`,
            '---',
            'body',
        ]);

        expect(result[1]).toBe(`telegram-post-clone: ${POST_LINK}`);
    });

    it('rewrites one entry of an inline list and leaves the other alone', async () => {
        const result = await rewrite([
            '---',
            `telegram-post-clone: [${CHANNEL_LINK}, https://t.me/c/999]`,
            '---',
        ]);

        expect(result[1]).toBe(`telegram-post-clone: [${POST_LINK}, https://t.me/c/999]`);
    });

    it('rewrites one item of a block list and preserves its indentation', async () => {
        const result = await rewrite([
            '---',
            'telegram-post-clone:',
            '  - https://t.me/c/999',
            `  - ${CHANNEL_LINK}`,
            '---',
        ]);

        expect(result[2]).toBe('  - https://t.me/c/999');
        expect(result[3]).toBe(`  - ${POST_LINK}`);
    });

    it('changes nothing outside the matched entry', async () => {
        const lines = [
            '---',
            'title: Trip notes',
            `telegram-post-clone: ${CHANNEL_LINK}`,
            'tags: [travel]',
            '---',
            '# Heading',
            '',
            'Body text with --- inside it.',
        ];

        const result = await rewrite(lines);

        const filterResult = result.filter((line, index) => line !== lines[index]);

        expect(filterResult).toHaveLength(1);
    });

    it('replaces only the first entry when the same channel is listed twice', async () => {
        const result = await rewrite([
            '---',
            'telegram-post-clone:',
            `  - ${CHANNEL_LINK}`,
            `  - ${CHANNEL_LINK}`,
            '---',
        ]);

        expect(result[2]).toBe(`  - ${POST_LINK}`);
        expect(result[3]).toBe(`  - ${CHANNEL_LINK}`);
    });

    it('matches an entry that is quoted in the note', async () => {
        const result = await rewrite([
            '---',
            `telegram-post-clone: "${CHANNEL_LINK}"`,
            '---',
        ]);

        expect(result[1]).toBe(`telegram-post-clone: ${POST_LINK}`);
    });

    it('keeps Windows line endings and a comment after the link', async () => {
        const result = await rewrite([
            '---\r',
            `telegram-post-clone: ${CHANNEL_LINK} # songs\r`,
            '---\r',
            'body',
        ]);

        expect(result).toEqual([
            '---\r',
            `telegram-post-clone: ${POST_LINK} # songs\r`,
            '---\r',
            'body',
        ]);
    });

    it('keeps the line break after a block scalar', async () => {
        const result = await rewrite([
            '---',
            'telegram-post-clone: >-',
            `  ${CHANNEL_LINK}`,
            'tags: [travel]',
            '---',
        ]);

        expect(result).toEqual([
            '---',
            `telegram-post-clone: ${POST_LINK}`,
            'tags: [travel]',
            '---',
        ]);
    });

    it('rewrites the last one of repeated keys, which is the one that is read', async () => {
        const result = await rewrite([
            '---',
            `telegram-post-clone: ${CHANNEL_LINK}`,
            `telegram-post-clone: ${CHANNEL_LINK}`,
            '---',
        ]);

        expect(result[1]).toBe(`telegram-post-clone: ${CHANNEL_LINK}`);
        expect(result[2]).toBe(`telegram-post-clone: ${POST_LINK}`);
    });

    // Writing a link the sync cannot parse would make the note look untracked, and the next
    // edit would publish a second post for it.
    it('refuses to write a link that is not a post link, without touching the file', async () => {
        const note = `---\ntelegram-post-clone: ${CHANNEL_LINK}\n---\n`;

        vault = await createTestVault({ 'note.md': note });
        const replacing = replaceTrackingLinkInFrontmatter({
            files: vault.config.files,
            relativePath: 'note.md',
            originalLink: CHANNEL_LINK,
            postLink: CHANNEL_LINK,
        });

        await expect(replacing).rejects.toThrow(/Refusing to write an unusable/);
        const notePath = vault.path('note.md');
        const text = await readFile(notePath, 'utf8');

        expect(text).toBe(note);
    });

    it('keeps an edit that is saved after the note is read', async () => {
        const note = `---\ntelegram-post-clone: ${CHANNEL_LINK}\n---\n`;

        vault = await createTestVault({ 'note.md': note });
        const { files } = vault.config;
        const notePath = vault.path('note.md');
        const replacing = replaceTrackingLinkInFrontmatter({
            files: {
                readText: async (options) => {
                    const text = await files.readText(options);

                    await files.write({
                        writes: [
                            {
                                operation: 'replace',
                                path: 'note.md',
                                content: Buffer.from('edited meanwhile'),
                                expectedHash: hashContent(note),
                            },
                        ],
                        execution: options.execution,
                    });

                    return text;
                },
                write: (options) => files.write(options),
            },
            relativePath: 'note.md',
            originalLink: CHANNEL_LINK,
            postLink: POST_LINK,
        });

        await expect(replacing).rejects.toMatchObject({ code: 'conflict' });
        const text = await readFile(notePath, 'utf8');

        expect(text).toBe('edited meanwhile');
    });

    it('fails when the note no longer lists the link', async () => {
        const rewriteResult = rewrite([
            '---',
            'telegram-post-clone: https://t.me/c/555',
            '---',
        ]);

        await expect(rewriteResult).rejects.toThrow(/no longer lists/);
    });

    it('fails when the tracking key is gone', async () => {
        const rewriteResult = rewrite([
            '---',
            'title: Something else',
            '---',
        ]);

        await expect(rewriteResult).rejects.toThrow(/no longer lists/);
    });
});
