import { DAILY_NOTE_FOLDER } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';

import type { VaultFileManager } from '../vault-store/VaultFileManager';

/**
 * What the vault tools can see. Everything excluded here is invisible to every tool, for
 * reads and writes alike. Per-tool response limits live next to each tool.
 */
export type VaultToolsConfig = {
    /** For the diary tracking items: they do not use `files` yet. */
    root: string;
    /** Sees the whole vault, so a tool checks the path before it uses it. */
    files: VaultFileManager;
    noteExtension: string;
    /** Vault-relative folders, excluded with everything below them. */
    excludedFolders: readonly string[];
    /** Folder names excluded at any depth. Dot-prefixed names are always excluded too. */
    excludedFolderNames: readonly string[];
    excludedFileSuffixes: readonly string[];
    /** Holds the diary entries, one `YYYY-MM-DD.md` file per day. */
    diaryFolder: string;
};

/** A factory rather than a constant, so tests can apply the same rules to a temporary vault. */
export function createVaultToolsConfig(root: string, files: VaultFileManager): VaultToolsConfig {
    return {
        root,
        files,
        noteExtension: '.md',
        excludedFolders: ['plugins'],
        // `.obsidian`, `.trash` and `.git` are covered by the dot-prefix rule.
        excludedFolderNames: ['node_modules'],
        // Excalidraw drawings are JSON scene data saved as markdown, not text.
        excludedFileSuffixes: ['.excalidraw.md'],
        // The same folder that `diary_append` writes the daily notes to.
        diaryFolder: DAILY_NOTE_FOLDER.replace(/\/$/, ''),
    };
}
