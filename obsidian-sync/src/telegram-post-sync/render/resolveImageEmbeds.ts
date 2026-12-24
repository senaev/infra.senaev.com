import { posix } from 'node:path';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

import { logger } from '../../logger';
import { findFileByName } from '../../vault-store/findFileByName';
import { nullIfNotFound } from '../../vault-store/nullIfNotFound';
import type { VaultFileManager } from '../../vault-store/VaultFileManager';
import { isIgnoredPath } from '../ignoredPaths';

const EMBED = /!\[\[([^\]]+)\]\]/g;

// Only still images are supported. GIFs are excluded on purpose: Telegram treats them as
// animations, and declaring one as `type: "photo"` risks failing the whole edit, which
// would take the rest of the note down with it. A local broken marker is safer.
const PHOTO_EXTENSIONS = new Set([
    '.png',
    '.jpg',
    '.jpeg',
    '.webp',
]);

export type EmbeddedImage = {
    /** The markdown refers to the image as `tg://photo?id=<id>`. */
    id: string;
    path: RelativePath;
};

export type ResolveImageEmbedsResult = {
    markdown: string;
    media: EmbeddedImage[];
};

type ListableFiles = Pick<VaultFileManager, 'list'>;

function brokenMarker(name: string): string {
    return `❌BROKEN_EMBED❌(${name})❌`;
}

/** The markdown for one embed. Adds its image to `media`, unless it is already there. */
async function resolveEmbed({
    files, rawTarget, media,
}: {
    files: ListableFiles;
    rawTarget: string;
    media: EmbeddedImage[];
}): Promise<string> {
    // `|` separates the display size in Obsidian embeds, not an alias.
    const target = (rawTarget.split('|')[0] ?? '').trim();
    const fileName = posix.basename(target);

    if (!fileName) {
        logger.warn({ rawTarget }, '⚠️ Empty image embed target');

        return brokenMarker(rawTarget);
    }

    const extension = posix.extname(fileName).toLowerCase();

    if (!PHOTO_EXTENSIONS.has(extension)) {
        logger.warn({ fileName }, '⚠️ Embed is not a supported image type');

        return brokenMarker(fileName);
    }

    const search = findFileByName({
        files,
        folder: '',
        includeFolder: (folder) => !isIgnoredPath(folder),
        name: fileName,
        execution: createCommandExecution(),
    });
    const path = await nullIfNotFound(search);

    if (path === null) {
        logger.warn({ fileName }, '⚠️ Embedded image not found in vault');

        return brokenMarker(fileName);
    }

    const existing = media.find((image) => image.path === path);

    if (existing !== undefined) {
        return `![](tg://photo?id=${existing.id})`;
    }

    const id = `img${media.length}`;

    media.push({
        id,
        path,
    });
    logger.info({
        fileName,
        id,
    }, '🖼 Resolved embedded image');

    return `![](tg://photo?id=${id})`;
}

/**
 * Rewrites Obsidian image embeds into Telegram rich-message media references.
 *
 *   ![[photo.png]]      ->  ![](tg://photo?id=img0)
 *   ![[photo.png|300]]  ->  ![](tg://photo?id=img0)   (display size is dropped)
 *
 * Files are located by filename anywhere in the vault, matching how Obsidian itself
 * resolves embeds. Anything that can't be resolved — a missing file, a note
 * transclusion, or an unsupported image type — is replaced with an inline broken marker
 * so the rest of the note still syncs.
 */
export async function resolveImageEmbeds(files: ListableFiles, body: string): Promise<ResolveImageEmbedsResult> {
    const media: EmbeddedImage[] = [];
    let markdown = '';
    let position = 0;

    for (const match of body.matchAll(EMBED)) {
        const [
            embed,
            rawTarget = '',
        ] = match;

        markdown += body.slice(position, match.index);
        markdown += await resolveEmbed({
            files,
            rawTarget,
            media,
        });
        position = match.index + embed.length;
    }

    return {
        markdown: markdown + body.slice(position),
        media,
    };
}
