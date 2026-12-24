import type { RelativePath } from '../types/Path/RelativePath';

/**
 * A file and a folder cannot have the same path. When a device has a file where the server has a
 * folder, or the other way round, the folder keeps the path and the file moves to the one made here:
 * `a/note.md` → `a/note (Conflicted copy).md`, or `a/note (Conflicted copy 2).md` if that exists too.
 */
export function createConflictedCopyPath({ path, isPathTaken }: {
    path: RelativePath;
    isPathTaken: (path: RelativePath) => boolean;
}): RelativePath {
    const nameStart = path.lastIndexOf('/') + 1;
    const dot = path.lastIndexOf('.');
    // A dot at the start of the name does not begin an extension.
    const extensionStart = dot > nameStart ? dot : path.length;
    const pathWithoutExtension = path.slice(0, extensionStart);
    const extension = path.slice(extensionStart);

    let copyPath = `${pathWithoutExtension} (Conflicted copy)${extension}`;

    for (let copyNumber = 2; isPathTaken(copyPath); copyNumber++) {
        copyPath = `${pathWithoutExtension} (Conflicted copy ${copyNumber})${extension}`;
    }

    return copyPath;
}
