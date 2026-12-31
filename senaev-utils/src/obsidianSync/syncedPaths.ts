import type { RelativePath } from '../types/Path/RelativePath';

/*
 * The same rules as in Obsidian Sync, with two differences: `node_modules` is not synced anywhere, and this plugin
 * does not sync itself.
 */

const SETTINGS_FOLDER = '.obsidian';
/** The open tabs of one device. */
const DEVICE_SETTINGS = new Set([
    'workspace.json',
    'workspace-mobile.json',
]);
const SETTINGS_SUBFOLDERS = new Set([
    'plugins',
    'snippets',
    'themes',
]);
const PLUGIN_FILES = new Set([
    'data.json',
    'main.js',
    'manifest.json',
    'styles.css',
]);
const THEME_FILES = new Set([
    'manifest.json',
    'theme.css',
]);
/** BRAT updates it on each device: a broken build that syncs itself could stop the sync everywhere. */
const OWN_PLUGIN = 'senaev-personal-tools';

export function isInSettingsFolder(path: RelativePath): boolean {
    return path.startsWith(`${SETTINGS_FOLDER}/`);
}

function isIgnoredName(name: string): boolean {
    return name === 'node_modules' || name.startsWith('.');
}

function isSyncedSettingsFile(names: readonly string[]): boolean {
    const [
        first = '',
        second = '',
        third = '',
    ] = names;

    if (names.length === 1) {
        return first.endsWith('.json') && !DEVICE_SETTINGS.has(first);
    }

    if (names.length === 2) {
        return first === 'snippets' && second.endsWith('.css');
    }

    if (names.length !== 3) {
        return false;
    }

    if (first === 'themes') {
        return THEME_FILES.has(third);
    }

    return first === 'plugins' && second !== OWN_PLUGIN && PLUGIN_FILES.has(third);
}

function isSyncedSettingsFolder(names: readonly string[]): boolean {
    const [
        first = '',
        second = '',
    ] = names;

    if (names.length < 2) {
        return names.length === 0 || SETTINGS_SUBFOLDERS.has(first);
    }

    if (names.length > 2) {
        return false;
    }

    return first === 'themes' || (first === 'plugins' && second !== OWN_PLUGIN);
}

export function isSyncedFile(path: RelativePath): boolean {
    const names = path.split('/');

    if (names[0] !== SETTINGS_FOLDER) {
        return !names.some(isIgnoredName);
    }

    const settingsNames = names.slice(1);

    return !settingsNames.some(isIgnoredName) && isSyncedSettingsFile(settingsNames);
}

/** Every folder with a synced file is synced too. */
export function isSyncedFolder(path: RelativePath): boolean {
    const names = path.split('/');

    if (names[0] !== SETTINGS_FOLDER) {
        return !names.some(isIgnoredName);
    }

    const settingsNames = names.slice(1);

    return !settingsNames.some(isIgnoredName) && isSyncedSettingsFolder(settingsNames);
}
