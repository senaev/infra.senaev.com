import { posix } from 'node:path';

import type { ExtractedLink } from 'senaev-utils/src/obsidianMarkdown/extractLinks';

export type LinkResolution =
    | { status: 'resolved'; path: string }
    | { status: 'ambiguous'; candidates: string[] }
    /** Matches no file, only the frontmatter `aliases` of these notes, which Obsidian does not resolve. */
    | { status: 'alias'; candidates: string[] }
    | { status: 'unresolved' }
    | { status: 'external'; url: string };

export type LinkIndex = {
    byLowerPath: Map<string, string>;
    byLowerName: Map<string, string[]>;
    byLowerAlias: Map<string, string[]>;
};

function pushTo(map: Map<string, string[]>, key: string, value: string): void {
    const list = map.get(key);

    if (list === undefined) {
        map.set(key, [value]);
    } else if (!list.includes(value)) {
        list.push(value);
    }
}

/** Obsidian resolves links case-insensitively, so the index is keyed by lower case. */
export function createLinkIndex(files: readonly string[], aliasesByNote: ReadonlyMap<string, readonly string[]>): LinkIndex {
    const index: LinkIndex = {
        byLowerPath: new Map(),
        byLowerName: new Map(),
        byLowerAlias: new Map(),
    };

    for (const file of files) {
        const lowerPath = file.toLowerCase();

        index.byLowerPath.set(lowerPath, file);
        const lowerFileName = posix.basename(file).toLowerCase();

        pushTo(index.byLowerName, lowerFileName, file);
    }

    for (const [
        note,
        aliases,
    ] of aliasesByNote) {
        for (const alias of aliases) {
            const lowerAlias = alias.toLowerCase();

            pushTo(index.byLowerAlias, lowerAlias, note);
        }
    }

    return index;
}

/** `[[Note]]` means `Note.md`, while `[[image.png]]` or `[[Note.md]]` name the file directly. */
function fileNameForms(target: string): string[] {
    const lower = target.toLowerCase();

    if (lower.endsWith('.md')) {
        return [lower];
    }

    return [
        lower,
        `${lower}.md`,
    ];
}

function fromCandidates(candidates: readonly string[] | undefined): LinkResolution | null {
    if (candidates === undefined || candidates.length === 0) {
        return null;
    }

    if (candidates.length === 1) {
        return {
            status: 'resolved',
            path: candidates[0] as string,
        };
    }

    return {
        status: 'ambiguous',
        candidates: [...candidates].sort(),
    };
}

function resolveRelative(index: LinkIndex, sourcePath: string, target: string): LinkResolution | null {
    for (const form of fileNameForms(target)) {
        const sourceFolder = posix.dirname(sourcePath);
        const relativePath = posix.join(sourceFolder, form);

        const joined = posix.normalize(relativePath);
        const path = joined.startsWith('../') ? undefined : index.byLowerPath.get(joined);

        if (path !== undefined) {
            return {
                status: 'resolved',
                path,
            };
        }
    }

    return null;
}

function resolveLinkPath(index: LinkIndex, target: string): LinkResolution | null {
    const trimmedTarget = target.replace(/^\/+/, '');

    const forms = fileNameForms(trimmedTarget);

    if (!target.includes('/')) {
        for (const form of forms) {
            const lowerNameMatches = index.byLowerName.get(form);

            const resolution = fromCandidates(lowerNameMatches);

            if (resolution !== null) {
                return resolution;
            }
        }

        return null;
    }

    for (const form of forms) {
        const exact = index.byLowerPath.get(form);

        if (exact !== undefined) {
            return {
                status: 'resolved',
                path: exact,
            };
        }
    }

    for (const form of forms) {
        // Only the files with this name, because a check of every file for every link is slow in a large vault.
        const lowerName = posix.basename(form);
        const suffixMatches = index.byLowerName.get(lowerName)
            ?.filter((path) => path.toLowerCase().endsWith(`/${form}`));
        const resolution = fromCandidates(suffixMatches);

        if (resolution !== null) {
            return resolution;
        }
    }

    return null;
}

/**
 * Resolves a link the way Obsidian does where Obsidian is unambiguous, and reports every
 * other case instead of guessing: several files with the same name are `ambiguous`, a match
 * through frontmatter aliases only is `alias`, nothing at all is `unresolved`.
 */
export function resolveLink(index: LinkIndex, sourcePath: string, link: ExtractedLink): LinkResolution {
    if (link.externalUrl !== null) {
        return {
            status: 'external',
            url: link.externalUrl,
        };
    }

    if (link.target === '') {
        return {
            status: 'resolved',
            path: sourcePath,
        };
    }

    const isExplicitlyRelative = link.target.startsWith('./') || link.target.startsWith('../');

    // Markdown links are written relative to the note; wikilinks only when they say so.
    const relative = link.kind === 'markdown' || isExplicitlyRelative
        ? resolveRelative(index, sourcePath, link.target)
        : null;

    if (relative !== null) {
        return relative;
    }

    const byPath = isExplicitlyRelative ? null : resolveLinkPath(index, link.target);

    if (byPath !== null) {
        return byPath;
    }

    const lowerTarget = link.target.toLowerCase();

    const aliasCandidates = index.byLowerAlias.get(lowerTarget);

    if (aliasCandidates === undefined) {
        return { status: 'unresolved' };
    }

    return {
        status: 'alias',
        candidates: [...aliasCandidates].sort(),
    };
}
