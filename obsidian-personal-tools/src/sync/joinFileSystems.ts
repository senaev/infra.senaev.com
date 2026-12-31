import type { ClientFileSystem } from 'senaev-utils/src/obsidianSync/ClientDevice';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';

/** The files of the vault and the settings of Obsidian as one file system. */
export function joinFileSystems({ vault, settings, isSettingsPath }: {
	vault: ClientFileSystem;
	settings: ClientFileSystem;
	isSettingsPath: (path: RelativePath) => boolean;
}): ClientFileSystem {
	const choose = (path: RelativePath) => isSettingsPath(path) ? settings : vault;

	return {
		list: async () => [...await vault.list(), ...await settings.list()],
		readFile: (path) => choose(path).readFile(path),
		writeFile: (path, change) => choose(path).writeFile(path, change),
		deleteFile: (path, replaced) => choose(path).deleteFile(path, replaced),
		createFolder: (path) => choose(path).createFolder(path),
		deleteFolder: (path) => choose(path).deleteFolder(path),
	};
}
