import { posix } from 'node:path';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { createTelegramRichMessage } from 'senaev-utils/src/utils/TelegramApi/createTelegramRichMessage';
import { editTelegramRichMessage } from 'senaev-utils/src/utils/TelegramApi/editTelegramRichMessage';
import type { TelegramRichMessageMedia } from 'senaev-utils/src/utils/TelegramApi/types';

import { TG_TOKEN_SENAEV_COM_BOT } from '../env';
import { logger } from '../logger';
import type { VaultFileManager } from '../vault-store/VaultFileManager';

import { hashRenderedNote } from './hashRenderedNote';
import { buildTelegramPostLink } from './parseTelegramPostLink';
import {
    deletePushedNoteHash,
    getPushedNoteHash,
    setPushedNoteHash,
} from './pushedNoteHashes';
import { readNoteTracking, TRACKING_KEY } from './readNoteTracking';
import { renderNoteForTelegram } from './render/renderNoteForTelegram';
import type { EmbeddedImage } from './render/resolveImageEmbeds';
import { findTrackingLink, replaceTrackingLinkInFrontmatter } from './replaceTrackingLinkInFrontmatter';
import { reportSyncError } from './reportSyncError';
import {
    deleteTrackedNote, setTrackedNote, type TrackedTarget,
} from './trackedNotes';

// The retries happen inside the Bot API call with nobody watching, so this is the only place
// a stalled push shows up as anything other than a long silence.
function logRateLimit({
    retryAfterSeconds,
    attempt,
}: {
    retryAfterSeconds: number;
    attempt: number;
}): void {
    logger.warn({
        retryAfterSeconds,
        attempt,
    }, '⏳ Rate limited by Telegram, retrying');
}

type InFlight = { pending: boolean };

// One entry per note currently being pushed. A single Obsidian save emits several inotify
// events, so without this the same edit would be sent two to four times. This is not a
// debounce — nothing is delayed; concurrent requests for the same note simply collapse
// into one follow-up run after the current push finishes.
const inFlight = new Map<string, InFlight>();

// Posts this process has published, keyed by note and the channel link they came from.
// Publishing is not idempotent, so whenever a note still points at a bare channel this is
// what distinguishes "publish the first post" from "the link never made it back into the
// note". Keyed by link rather than position so that reordering the list can't shift the
// guard onto the wrong entry, and holding the message id so the post can be reused.
const publishedInThisProcess = new Map<string, number>();

function publishGuardKey(relativePath: string, link: string): string {
    return `${relativePath}\n${link}`;
}

/**
 * Returns the post this note's channel link should write into, publishing one if needed.
 *
 * A note that still points at a bare channel after we have already published for it means
 * the link we wrote back was lost. That happens for real: Obsidian Sync can replace the file
 * with a copy from a device that was editing it before the write-back landed, silently
 * reverting the frontmatter. Publishing again would leave a duplicate post behind and the
 * note would never converge, so the existing post is reused and the write-back retried.
 *
 * Deliberately leaves the note alone: recording the id is the caller's job, so that the
 * unrecoverable window between "post exists" and "note knows about it" is visible at the
 * call site rather than buried in here.
 */
async function resolvePostForChannel({
    relativePath,
    link,
    chatId,
    markdown,
    media,
}: {
    relativePath: string;
    link: string;
    chatId: string;
    markdown: string;
    media: TelegramRichMessageMedia[];
}): Promise<{ messageId: number; reused: boolean }> {
    const guardKey = publishGuardKey(relativePath, link);
    const alreadyPublished = publishedInThisProcess.get(guardKey);

    if (alreadyPublished !== undefined) {
        logger.warn(
            {
                relativePath,
                messageId: alreadyPublished,
                link,
            },
            '⚠️ Note points at the channel again — reusing the post already published for it'
        );

        return {
            messageId: alreadyPublished,
            reused: true,
        };
    }

    logger.info({
        relativePath,
        chatId,
    }, '🆕 Publishing a new post for channel-only link');

    const messageId = await createTelegramRichMessage({
        chatId,
        markdown,
        media,
        token: TG_TOKEN_SENAEV_COM_BOT,
        onRateLimited: logRateLimit,
    });

    publishedInThisProcess.set(guardKey, messageId);
    logger.info({
        relativePath,
        messageId,
    }, '✅ Post published');

    return {
        messageId,
        reused: false,
    };
}

/** Reads the images that go to Telegram with the note. */
async function readImages(files: VaultFileManager, images: EmbeddedImage[]): Promise<TelegramRichMessageMedia[]> {
    const media: TelegramRichMessageMedia[] = [];

    for (const { id, path } of images) {
        const content = await files.read({
            path,
            maxBytes: MAX_FILE_BYTES,
            execution: createCommandExecution(),
        });

        media.push({
            id,
            fileName: posix.basename(path),
            content,
        });
    }

    return media;
}

/** Pushes one mirror and returns the link the content now lives at. */
async function pushTarget({
    files, relativePath, content, entry, markdown, media,
}: {
    files: VaultFileManager;
    relativePath: string;
    content: string;
    entry: TrackedTarget;
    markdown: string;
    media: TelegramRichMessageMedia[];
}): Promise<string> {
    if (entry.target.kind === 'channel') {
        // Checked before the post exists: a link that is not written in place, e.g. a YAML alias, could not be
        // replaced with the link of the post, and each restart would publish one more post.
        if (findTrackingLink(content, entry.link) === null) {
            throw new Error(`Write the link itself under ${TRACKING_KEY}, not a reference to it`);
        }

        const { chatId } = entry.target;
        const { messageId, reused } = await resolvePostForChannel({
            relativePath,
            link: entry.link,
            chatId,
            markdown,
            media,
        });
        const postLink = buildTelegramPostLink(chatId, messageId);

        if (reused) {
            // The post holds the content from when it was published, and the note has almost
            // certainly been edited since — that edit is usually what triggered this push.
            logger.info({
                relativePath,
                messageId,
            }, '📝 Bringing the reused post up to date');

            const outcome = await editTelegramRichMessage({
                chatId,
                messageId,
                markdown,
                media,
                token: TG_TOKEN_SENAEV_COM_BOT,
                onRateLimited: logRateLimit,
            });

            logger.info({
                relativePath,
                messageId,
                outcome,
            }, '✅ Reused post brought up to date');
        }

        try {
            await replaceTrackingLinkInFrontmatter({
                files,
                relativePath,
                originalLink: entry.link,
                postLink,
            });
        } catch (error) {
            // The post exists but nothing points at it. Surface the link so it can be pasted
            // in by hand — it cannot be recovered from the Bot API, which has no getMessage.
            throw new Error(`Published ${postLink} but failed to write it back to "${relativePath}" — ` + `add it to the note's frontmatter manually. Cause: ${
                stringifyUnknownError(error)
            }`);
        }

        return postLink;
    }

    const { chatId, messageId } = entry.target;

    logger.info({
        relativePath,
        messageId,
    }, '📝 Editing the tracked post');

    const outcome = await editTelegramRichMessage({
        chatId,
        messageId,
        markdown,
        media,
        token: TG_TOKEN_SENAEV_COM_BOT,
        onRateLimited: logRateLimit,
    });

    logger.info(
        {
            relativePath,
            messageId,
            outcome,
        },
        outcome === 'updated' ? '✅ Post updated' : '➖ Post already up to date'
    );

    return entry.link;
}

async function pushOnce(files: VaultFileManager, relativePath: string): Promise<void> {
    const result = await readNoteTracking(files, relativePath);

    if (result === null) {
        // The note lost its tracking key or vanished between the event and this read.
        if (deleteTrackedNote(relativePath)) {
            await deletePushedNoteHash(files, relativePath);
            logger.info({ relativePath }, '🚫 Note is no longer tracked, leaving the post as is');
        }

        return;
    }

    const {
        tracked, aliases, content,
    } = result;

    setTrackedNote(tracked);

    const storedHash = getPushedNoteHash(relativePath);

    const { markdown, media: images } = await renderNoteForTelegram({
        files,
        content,
        aliases,
    });
    const currentLinks = tracked.targets.map((entry) => entry.link);
    const currentHash = hashRenderedNote({
        markdown,
        media: images,
        telegramPostCloneLinks: currentLinks,
    });

    if (storedHash === currentHash) {
        logger.info({
            relativePath,
            hash: currentHash,
        }, '➖ Note unchanged since its last push');

        return;
    }

    logger.info(
        {
            relativePath,
            targets: currentLinks,
            characters: markdown.length,
            images: images.length,
            storedHash: storedHash ?? null,
            currentHash,
        },
        '📤 Syncing note to Telegram'
    );

    const media = await readImages(files, images);

    // Targets are independent mirrors, so one failure must not strand the others. Failures
    // are collected and reported together once every target has had its turn.
    const failures: string[] = [];
    const finalLinks: string[] = [];

    for (const entry of tracked.targets) {
        try {
            const finalLink = await pushTarget({
                files,
                relativePath,
                content,
                entry,
                markdown,
                media,
            });

            finalLinks.push(finalLink);
        } catch (error) {
            failures.push(`${entry.link}: ${stringifyUnknownError(error)}`);
        }
    }

    if (failures.length > 0) {
        // No hash is recorded, so the next pass retries this note rather than mistaking it for
        // one that is already up to date.
        throw new Error(`${failures.length} of ${tracked.targets.length} targets failed\n${failures.join('\n')}`);
    }

    // Fingerprinted against the links the content actually landed on, which differ from the
    // ones read above whenever a channel-only link was just turned into a post link. Recording
    // the pre-push value would look stale at once and cost a redundant push.
    const pushedHash = hashRenderedNote({
        markdown,
        media: images,
        telegramPostCloneLinks: finalLinks,
    });

    await setPushedNoteHash({
        files,
        relativePath,
        hash: pushedHash,
    });
    logger.info({
        relativePath,
        hash: pushedHash,
    }, '🔖 Recorded content hash for this note');
}

/**
 * Renders a note and mirrors it into every Telegram post it is linked to, publishing new
 * posts for any channel-only links.
 *
 * Never rejects — failures are logged and mirrored to the cluster chat, because callers
 * are filesystem event handlers with nobody left to catch.
 */
export function syncNoteToTelegramPost(files: VaultFileManager, relativePath: string): Promise<void> {
    const existing = inFlight.get(relativePath);

    if (existing) {
        existing.pending = true;
        logger.info({ relativePath }, '⏭ Push already running, queued one follow-up');

        return Promise.resolve();
    }

    const state: InFlight = { pending: false };

    inFlight.set(relativePath, state);

    return (async () => {
        try {
            do {
                state.pending = false;
                await pushOnce(files, relativePath);
            } while (state.pending);
        } catch (error) {
            await reportSyncError(`Failed to sync note "${relativePath}"`, error);
        } finally {
            inFlight.delete(relativePath);
        }
    })();
}
