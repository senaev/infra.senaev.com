import { stripFrontmatter } from 'senaev-utils/src/obsidianNotes/stripFrontmatter';
import { replaceWikiLinksWithHighlights } from 'senaev-utils/src/obsidianMarkdown/replaceWikiLinksWithHighlights';

import type { VaultFileManager } from '../../vault-store/VaultFileManager';
import { readFrontmatterList } from '../readFrontmatterList';

import { appendAliasesToTitle } from './appendAliasesToTitle';
import { cutHistorySection } from './cutHistorySection';
import { ensureEmptyLineAfterTables } from './ensureEmptyLineAfterTables';
import { markTitleAsProvisioned } from './markTitleAsProvisioned';
import { preserveParagraphLineBreaks } from './preserveParagraphLineBreaks';
import { type EmbeddedImage, resolveImageEmbeds } from './resolveImageEmbeds';

export type RenderedNote = {
    markdown: string;
    media: EmbeddedImage[];
};

/**
 * Turns raw note content into the `markdown` + `media` pair that Telegram's
 * `InputRichMessage` expects.
 *
 * Telegram uses Rich Markdown. Explicit paragraph line breaks preserve the line layout
 * of the Obsidian note.
 *
 * Step order matters in three places: embeds must be resolved before wikilinks, otherwise
 * the wikilink pass would match the `[[...]]` inside an `![[...]]` embed; the title must be
 * marked before aliases are inserted, so the marker lands on the real title rather than on
 * the first alias; and aliases go in last so they are never themselves processed as note
 * content.
 */
export async function renderNoteForTelegram(
    files: Pick<VaultFileManager, 'list'>,
    rawContent: string
): Promise<RenderedNote> {
    const { frontmatter, body } = stripFrontmatter(rawContent);
    const aliases = readFrontmatterList(frontmatter, 'aliases');

    const withoutHistory = cutHistorySection(body);
    const { markdown: withImages, media } = await resolveImageEmbeds(files, withoutHistory);
    const withLinks = replaceWikiLinksWithHighlights(withImages);
    const spaced = ensureEmptyLineAfterTables(withLinks);
    const trimmedMarkdown = spaced.trim();

    const withLineBreaks = preserveParagraphLineBreaks(trimmedMarkdown);
    const marked = markTitleAsProvisioned(withLineBreaks);

    return {
        markdown: appendAliasesToTitle(marked, aliases),
        media,
    };
}
