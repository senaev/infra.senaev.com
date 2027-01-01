import type { RelativePath } from '../types/Path/RelativePath';

/** The folder of a normalized path, `''` for the root. It has no `node:path`, so it also works in Obsidian. */
export function getParentPath(path: RelativePath): RelativePath {
    const end = path.lastIndexOf('/');

    if (end === -1) {
        return '';
    }

    return path.slice(0, end);
}
