import { decodeTextFile } from 'senaev-utils/src/files/readTextFile';
import { type ExtractedLink, extractLinks } from 'senaev-utils/src/obsidianMarkdown/extractLinks';
import type { UnsignedInteger } from 'senaev-utils/src/types/Number/UnsignedInteger';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import type { Sha256Hash } from 'senaev-utils/src/utils/crypto/sha256/Sha256Hash';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';

import { parseNoteFrontmatter } from '../markdown/parseNoteFrontmatter';
import type { ServerIndex } from '../sync-server/ServerIndex';
import { hashBytes } from '../vault-tools/access/vaultFiles';

import {
    VaultFileMemoryCache, type VaultFileMemoryCacheRemovalReason, type VaultFileMemoryCacheUsage,
} from './VaultFileMemoryCache';
import { VaultFileTree } from './VaultFileTree';

/** All features get the same object, so nobody may change it. `null` for a note without frontmatter. */
export type NoteFrontmatter = Readonly<JsonObject> | null;

export type ParsedNoteFrontmatter =
    | { type: 'parsed'; frontmatter: NoteFrontmatter }
    | { type: 'invalid'; message: string };

/** All features get the same list, so nobody may change it. */
export type NoteLinks = {
    /** Of the version of the note that has these links. */
    hash: Sha256Hash;
    links: readonly Readonly<ExtractedLink>[];
};

type ParsedNote = {
    hash: Sha256Hash;
    frontmatter: ParsedNoteFrontmatter;
    /** `null` until somebody needs them: it takes some milliseconds to find the links of a note. */
    links: NoteLinks | null;
};

export type VaultMemoryUsage = VaultFileMemoryCacheUsage & {
    frontmatters: UnsignedInteger;
    notesWithLinks: UnsignedInteger;
};

export function parseFrontmatterBytes(bytes: Uint8Array): ParsedNoteFrontmatter {
    try {
        const text = decodeTextFile(bytes, bytes.byteLength);

        return {
            type: 'parsed',
            frontmatter: parseNoteFrontmatter(text),
        };
    } catch (error) {
        return {
            type: 'invalid',
            message: stringifyUnknownError(error),
        };
    }
}

/** Fails when the note is not text. */
export function parseLinksBytes(bytes: Uint8Array): NoteLinks {
    const text = decodeTextFile(bytes, bytes.byteLength);

    return {
        hash: hashBytes(bytes),
        links: extractLinks(text),
    };
}

/**
 * Everything that the vault store keeps in memory, shared by all file managers:
 *
 * - the tree: which files and folders there are. It follows the index by itself;
 * - the contents of the files used during the last day;
 * - the parsed frontmatter and links of each note that was read or written, for as long as the note does not change.
 *
 * `remember` and `forget` change the contents and the parsed note together, so they are always of the same version.
 */
export class VaultMemory {
    public readonly tree: VaultFileTree;
    private readonly contents: VaultFileMemoryCache;
    private readonly notes = new Map<RelativePath, ParsedNote>();

    public constructor({ index, onContentRemoval }: {
        index: ServerIndex;
        onContentRemoval: (reason: VaultFileMemoryCacheRemovalReason) => void;
    }) {
        this.tree = new VaultFileTree(index);
        this.contents = new VaultFileMemoryCache({ onRemoval: onContentRemoval });
    }

    public getContent(path: RelativePath): Buffer | undefined {
        return this.contents.get(path);
    }

    /** `undefined` when the note was not read yet. */
    public getFrontmatter(path: RelativePath): ParsedNoteFrontmatter | undefined {
        return this.notes.get(path)?.frontmatter;
    }

    /** `undefined` when the contents of the note are needed first. Fails when the note is not text. */
    public getLinks(path: RelativePath): NoteLinks | undefined {
        const note = this.notes.get(path);

        if (note === undefined) {
            return undefined;
        }

        if (note.links === null) {
            const content = this.contents.get(path);

            if (content === undefined) {
                return undefined;
            }

            note.links = parseLinksBytes(content);
        }

        return note.links;
    }

    public remember(path: RelativePath, bytes: Buffer): void {
        this.contents.remember(path, bytes);

        if (!path.endsWith('.md')) {
            return;
        }

        const hash = hashBytes(bytes);

        // The same version comes again when its contents left the memory and were read from the disk.
        if (this.notes.get(path)?.hash !== hash) {
            this.notes.set(path, {
                hash,
                frontmatter: parseFrontmatterBytes(bytes),
                links: null,
            });
        }
    }

    public forget(path: RelativePath): void {
        this.contents.forget(path);
        this.notes.delete(path);
    }

    public usage(): VaultMemoryUsage {
        const notes = [...this.notes.values()];

        return {
            ...this.contents.usage(),
            frontmatters: notes.length,
            notesWithLinks: notes.filter(({ links }) => links !== null).length,
        };
    }
}
