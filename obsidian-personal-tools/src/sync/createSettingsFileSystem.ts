import type { DataAdapter } from 'obsidian';
import type { ClientEntry, ClientFile, ClientFileSystem } from 'senaev-utils/src/obsidianSync/ClientDevice';
import { isSyncedFile, isSyncedFolder } from 'senaev-utils/src/obsidianSync/syncedPaths';
import type { RelativePath } from 'senaev-utils/src/types/Path/RelativePath';
import { areSameBytes } from './areSameBytes';

export type SettingsAdapter = Pick<
	DataAdapter,
	'exists' | 'list' | 'mkdir' | 'readBinary' | 'stat' | 'trashLocal' | 'writeBinary'
>;

/** `.obsidian/plugins/<name>` or `.obsidian/themes/<name>`. */
function isPluginOrTheme(folder: RelativePath): boolean {
	return folder.split('/').length === 3;
}

/** The settings of Obsidian in `.obsidian/`. They are hidden, so Obsidian does not list them as files of the vault. */
export function createSettingsFileSystem({ adapter, settingsFolder }: {
	adapter: SettingsAdapter;
	settingsFolder: RelativePath;
}): ClientFileSystem {
	async function getFileEntry(path: RelativePath): Promise<ClientEntry[]> {
		const stat = await adapter.stat(path);

		return stat === null ? [] : [{ type: 'file', path, createdAt: stat.ctime, modifiedAt: stat.mtime }];
	}

	async function listFolder(folder: RelativePath): Promise<ClientEntry[]> {
		const { files, folders } = await adapter.list(folder);
		const entries = await Promise.all([
			...files.filter(isSyncedFile).map(getFileEntry),
			...folders.filter(isSyncedFolder).map(listFolder),
		]);

		return [{ type: 'folder', path: folder }, ...entries.flat()];
	}

	async function readFile(path: RelativePath): Promise<ClientFile | null> {
		// Before the reading: if the file changes meanwhile, its new time differs from this one, and it is read again.
		const stat = await adapter.stat(path);

		if (stat?.type !== 'file') {
			return null;
		}

		const content = await adapter.readBinary(path);

		return {
			content: new Uint8Array(content),
			createdAt: stat.ctime,
			modifiedAt: stat.mtime,
		};
	}

	/** Also `false` when the file changes during the reading. */
	async function hasContent(path: RelativePath, expected: Uint8Array): Promise<boolean> {
		const file = await readFile(path);
		const stat = await adapter.stat(path);

		return file !== null && file.modifiedAt === stat?.mtime && areSameBytes(file.content, expected);
	}

	return {
		list: () => listFolder(settingsFolder),
		readFile,
		writeFile: async (path, { replaced, file }) => {
			const isExpected = replaced === null
				? !await adapter.exists(path)
				: await hasContent(path, replaced);

			if (!isExpected) {
				return false;
			}

			const content = new Uint8Array(file.content).buffer;

			await adapter.writeBinary(path, content, { ctime: file.createdAt, mtime: file.modifiedAt });

			return true;
		},
		deleteFile: async (path, replaced) => {
			if (!await hasContent(path, replaced)) {
				return false;
			}

			await adapter.trashLocal(path);

			return true;
		},
		createFolder: async (path) => {
			if (await adapter.exists(path)) {
				return false;
			}

			await adapter.mkdir(path);

			return true;
		},
		deleteFolder: async (path) => {
			if (!await adapter.exists(path)) {
				return false;
			}

			const { files, folders } = await adapter.list(path);
			const isEmpty = files.length === 0 && folders.length === 0;
			// A plugin can have its own files that do not sync. They go to the trash with it.
			const isUninstalled = isPluginOrTheme(path) && !files.some(isSyncedFile);

			if (!isEmpty && !isUninstalled) {
				return false;
			}

			await adapter.trashLocal(path);

			return true;
		},
	};
}
