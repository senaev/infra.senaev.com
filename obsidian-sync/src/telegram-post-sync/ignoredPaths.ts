/** Directories that never contain syncable notes and would only add watch/scan cost. */
const IGNORED_DIRECTORIES = new Set([
    '.obsidian',
    '.trash',
    '.git',
    'node_modules',
]);

/** True when any path segment is an ignored directory. */
export function isIgnoredPath(relativePath: string): boolean {
    return relativePath.split('/').some((segment) => IGNORED_DIRECTORIES.has(segment));
}

/** True for a markdown file outside the ignored directories. */
export function isSyncableNote(relativePath: string): boolean {
    return relativePath.endsWith('.md') && !isIgnoredPath(relativePath);
}
