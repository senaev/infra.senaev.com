import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { decodeTextFile, MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import { createFileDiffAsync } from 'senaev-utils/src/files/createFileDiffAsync';
import { type FileDiff } from 'senaev-utils/src/files/createFileDiff';
import { invalidArguments } from 'senaev-utils/src/commands/CommandError';
import type { Sha256Hash } from 'senaev-utils/src/utils/crypto/sha256/Sha256Hash';

import { assertByteHash, hashBytes } from '../../vault-store/fileBytes';
import type { VaultWrite } from '../../vault-store/VaultFileManager';
import { assertFilePath } from '../access/vaultFiles';
import { readVaultNotes, type VaultNotes } from '../access/readVaultNotes';
import {
    assertNotePath, isNotePath, normalizeVaultPath,
} from '../access/vaultAccess';
import { createLinkIndex, resolveLink } from '../markdown/resolveLink';
import {
    applyTextEdits, pointsRelativelyAt, rewriteLinkTarget, type TextEdit,
} from '../markdown/rewriteLinkTarget';
import type { VaultToolsConfig } from '../vaultToolsConfig';

import { withNoteExtension } from './createCommand';

const MAX_DIFF_CHARS_PER_RESPONSE = 30_000;

const MAX_REPORTED_SKIPPED_LINKS = 50;

type NoteUpdate = {
    /** The path of the note before the move. */
    source: string;
    /** The path after the move: differs from `source` only for the moved note. */
    target: string;
    /** Of the note before the move. */
    hash: Sha256Hash;
    before: string;
    after: string;
    rewrittenLinks: number;
};

type SkippedLink = {
    source: string;
    line: number;
    raw: string;
    /** `ambiguous` and `alias` links did not resolve to the note before the move either. */
    reason: 'ambiguous' | 'alias' | 'not_rewritable';
};

/**
 * Compares every link before and after the move: a link that resolved to a file and would
 * resolve to anything else afterwards is rewritten. This covers backlinks, the relative links
 * inside the moved note, and links that the new name would make ambiguous.
 */
async function planLinkUpdates({
    config, notes, path, newPath, execution,
}: {
    config: VaultToolsConfig;
    notes: VaultNotes;
    path: string;
    newPath: string;
    execution: CommandExecution;
}) {
    const rename = (file: string) => file === path ? newPath : file;
    const indexBefore = createLinkIndex(notes.files, notes.aliasesByNote);
    const renamedFiles = notes.files.map(rename);

    const indexAfter = createLinkIndex(
        renamedFiles,
        new Map([...notes.aliasesByNote].map(([
            note,
            aliases,
        ]) => [
            rename(note),
            aliases,
        ]))
    );
    const updates: NoteUpdate[] = [];
    const skippedLinks: SkippedLink[] = [];

    for (const [
        source,
        { hash, links },
    ] of notes.linksByNote) {
        await execution.checkpoint();
        const target = rename(source);
        const edits: TextEdit[] = [];

        for (const link of links) {
            const before = resolveLink(indexBefore, source, link);

            if (before.status === 'resolved') {
                const linkedPath = rename(before.path);
                const after = resolveLink(indexAfter, target, link);
                // The resolver also finds a Markdown link by name, as Obsidian does, but a
                // relative link that only works that way is broken everywhere else.
                const mustStayRelative = link.kind === 'markdown' && pointsRelativelyAt(source, link, before.path);
                const resolvesToLinkedPath = after.status === 'resolved' && after.path === linkedPath;
                const stillLinks = resolvesToLinkedPath && (!mustStayRelative || pointsRelativelyAt(target, link, linkedPath));

                if (stillLinks) {
                    continue;
                }

                const edit = rewriteLinkTarget(indexAfter, target, link, linkedPath);

                if (edit === null) {
                    skippedLinks.push({
                        source: target,
                        line: link.line,
                        raw: link.raw,
                        reason: 'not_rewritable',
                    });
                } else {
                    edits.push(edit);
                }
            } else if ((before.status === 'ambiguous' || before.status === 'alias') && before.candidates.includes(path)) {
                skippedLinks.push({
                    source: target,
                    line: link.line,
                    raw: link.raw,
                    reason: before.status,
                });
            }
        }

        if (source !== path && edits.length === 0) {
            continue;
        }

        const bytes = await config.files.read({
            path: source,
            maxBytes: MAX_FILE_BYTES,
            execution,
        });

        // The edits fit only the version that has these links.
        assertByteHash(bytes, hash);
        const before = decodeTextFile(bytes, MAX_FILE_BYTES);

        updates.push({
            source,
            target,
            hash,
            before,
            after: applyTextEdits(before, edits),
            rewrittenLinks: edits.length,
        });
    }

    return {
        updates,
        skippedLinks,
    };
}

async function collectDiffs(updates: readonly NoteUpdate[], execution: CommandExecution) {
    const diffs: ({ path: string } & FileDiff)[] = [];
    const notesWithoutDiff: string[] = [];
    let remainingChars = MAX_DIFF_CHARS_PER_RESPONSE;

    for (const update of updates) {
        if (update.before === update.after) {
            continue;
        }

        const diff = await createFileDiffAsync(update.target, update.before, update.after, execution);

        if (diff.diff.length <= remainingChars) {
            diffs.push({
                path: update.target,
                ...diff,
            });
            remainingChars -= diff.diff.length;
        } else {
            notesWithoutDiff.push(update.target);
        }
    }

    return {
        diffs,
        notesWithoutDiff,
    };
}

export type MoveCommandInput = {
    path: string;
    newPath: string;
};

/**
 * Renames or moves a note and updates the links to it. The new file is written first and
 * the old one deleted last, so a failure in between leaves a duplicate, never a lost note.
 */
export async function moveCommand(config: VaultToolsConfig, input: MoveCommandInput, execution: CommandExecution) {
    execution.throwIfAborted();
    const path = normalizeVaultPath(input.path);
    const isNote = isNotePath(config, path);
    const requestedPath = normalizeVaultPath(input.newPath);
    const newPath = isNote ? withNoteExtension(config, requestedPath) : requestedPath;

    if (newPath === path) {
        throw invalidArguments('"newPath" is the same as "path"');
    }

    assertFilePath(config, path);
    const sourceBytes = await config.files.read({
        path,
        maxBytes: MAX_FILE_BYTES,
        execution,
    });

    if (isNote) {
        decodeTextFile(sourceBytes, MAX_FILE_BYTES);
        assertNotePath(config, newPath);
    } else {
        assertFilePath(config, newPath);
    }

    const notes = await readVaultNotes(config, execution);
    const { updates, skippedLinks } = await planLinkUpdates({
        config,
        notes,
        path,
        newPath,
        execution,
    });
    const movedNote = updates.find((update) => update.source === path);

    if (isNote && movedNote === undefined) {
        throw new Error(`Could not read "${path}"`);
    }

    const diffResult = await collectDiffs(updates, execution);
    const backlinkWrites = updates
        .filter((update) => update !== movedNote)
        .map((update): VaultWrite => {
            return {
                operation: 'replace',
                path: update.source,
                content: Buffer.from(update.after),
                expectedHash: update.hash,
            };
        });

    // Not the `move` operation: the content of a moved note can change, and the old file must stay
    // until the links to it are updated.
    await config.files.write({
        writes: [
            {
                operation: 'create',
                path: newPath,
                content: movedNote === undefined ? sourceBytes : Buffer.from(movedNote.after),
            },
            ...backlinkWrites,
            {
                operation: 'remove',
                path,
                expectedHash: movedNote === undefined ? hashBytes(sourceBytes) : movedNote.hash,
            },
        ],
        execution,
    });

    return {
        path,
        newPath,
        changedNotes: updates.filter((update) => update.before !== update.after).length,
        rewrittenLinks: updates.reduce((sum, update) => sum + update.rewrittenLinks, 0),
        ...diffResult,
        skippedLinkCount: skippedLinks.length,
        skippedLinks: skippedLinks.slice(0, MAX_REPORTED_SKIPPED_LINKS),
        ...notes.scan,
    };
}

export type MoveCommandResult = Awaited<ReturnType<typeof moveCommand>>;
