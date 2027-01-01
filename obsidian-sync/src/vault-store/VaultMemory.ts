import { decodeTextFile } from 'senaev-utils/src/files/readTextFile';
import type { UnsignedInteger } from 'senaev-utils/src/types/Number/UnsignedInteger';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';

import { parseNoteFrontmatter } from '../markdown/parseNoteFrontmatter';
import type { ServerIndex } from '../sync-server/ServerIndex';

import {
    VaultFileMemoryCache, type VaultFileMemoryCacheRemovalReason, type VaultFileMemoryCacheUsage,
} from './VaultFileMemoryCache';
import { VaultFileTree } from './VaultFileTree';

/** All features get the same object, so nobody may change it. `null` for a note without frontmatter. */
export type NoteFrontmatter = Readonly<JsonObject> | null;

export type ParsedNoteFrontmatter =
    | { type: 'parsed'; frontmatter: NoteFrontmatter }
    | { type: 'invalid'; message: string };

export type VaultMemoryUsage = VaultFileMemoryCacheUsage & {
    frontmatters: UnsignedInteger;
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

/**
 * Everything that the vault store keeps in memory, shared by all file managers:
 *
 * - the tree: which files and folders there are. It follows the index by itself;
 * - the contents of the files used during the last day;
 * - the parsed frontmatter of each note that was read or written, for as long as the note does not change.
 *
 * `remember` and `forget` change the contents and the frontmatter together, so they are always of the same version.
 */
export class VaultMemory {
    public readonly tree: VaultFileTree;
    private readonly contents: VaultFileMemoryCache;
    private readonly frontmatters = new Map<RelativePath, ParsedNoteFrontmatter>();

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
        return this.frontmatters.get(path);
    }

    public remember(path: RelativePath, bytes: Buffer): void {
        this.contents.remember(path, bytes);

        if (path.endsWith('.md')) {
            const frontmatter = parseFrontmatterBytes(bytes);

            this.frontmatters.set(path, frontmatter);
        }
    }

    public forget(path: RelativePath): void {
        this.contents.forget(path);
        this.frontmatters.delete(path);
    }

    public usage(): VaultMemoryUsage {
        return {
            ...this.contents.usage(),
            frontmatters: this.frontmatters.size,
        };
    }
}
