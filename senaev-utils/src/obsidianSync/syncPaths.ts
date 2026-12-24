import type { RelativePath } from '../types/Path/RelativePath';

export function isMarkdownPath(path: RelativePath): boolean {
    return path.toLowerCase().endsWith('.md');
}

/** A `.json` file with settings of Obsidian or of a plugin. */
export function isSettingsPath(path: RelativePath): boolean {
    return path.startsWith('.obsidian/') && path.toLowerCase().endsWith('.json');
}

/** A free name for the file that loses its own one, e.g. `a/note (Conflicted copy).md`. */
export function conflictedCopyPath(path: RelativePath, isTaken: (path: RelativePath) => boolean): RelativePath {
    const nameStart = path.lastIndexOf('/') + 1;
    const dot = path.lastIndexOf('.');
    // A dot at the start of the name does not begin an extension.
    const end = dot > nameStart ? dot : path.length;
    const copyPath = (suffix: string) => `${path.slice(0, end)} (${suffix})${path.slice(end)}`;

    let candidate = copyPath('Conflicted copy');

    for (let index = 2; isTaken(candidate); index++) {
        candidate = copyPath(`Conflicted copy ${index}`);
    }

    return candidate;
}
