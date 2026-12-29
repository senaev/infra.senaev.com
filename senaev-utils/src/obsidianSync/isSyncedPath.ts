import type { RelativePath } from '../types/Path/RelativePath';

const SETTINGS_FOLDER = '.obsidian';
/** The open tabs of one device, and this plugin itself: a broken build must not reach the other devices. */
const EXCLUDED_SETTINGS = new Set([
    'workspace.json',
    'workspace-mobile.json',
    'plugins/senaev-personal-tools',
]);

/**
 * For a file or a folder. Nothing below a folder that is not synced is asked about, so a caller that lists paths must
 * not go into such a folder.
 */
export function isSyncedPath(path: RelativePath): boolean {
    const names = path.split('/');
    const isSettings = names[0] === SETTINGS_FOLDER;
    const namesInVault = isSettings ? names.slice(1) : names;
    const settingsPath = namesInVault.join('/');

    if (isSettings && EXCLUDED_SETTINGS.has(settingsPath)) {
        return false;
    }

    // Hidden files are the trash, Git and the temporary files of a write.
    return namesInVault.every((name) => name !== 'node_modules' && !name.startsWith('.'));
}
