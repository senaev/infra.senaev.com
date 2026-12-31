import type { RelativePath } from '../types/Path/RelativePath';

const TEXT_EXTENSIONS = [
    '.md',
    '.txt',
    '.csv',
];

/** `null` when two versions of the file cannot be merged: then both files stay. */
export function getMergeType(path: RelativePath): 'merge_texts' | 'merge_settings' | null {
    const lowerCasePath = path.toLowerCase();

    if (TEXT_EXTENSIONS.some((extension) => lowerCasePath.endsWith(extension))) {
        return 'merge_texts';
    }

    if (path.startsWith('.obsidian/') && lowerCasePath.endsWith('.json')) {
        return 'merge_settings';
    }

    return null;
}
