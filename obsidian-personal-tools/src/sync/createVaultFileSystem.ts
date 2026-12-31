import type { DataAdapter, FileManager, TFile, Vault } from 'obsidian';
import type { ClientEntry, ClientFileSystem } from 'senaev-utils/src/obsidianSync/ClientDevice';
import { isSyncedFile, isSyncedFolder } from 'senaev-utils/src/obsidianSync/syncedPaths';
import { decodeMergeableText } from 'senaev-utils/src/obsidianSync/syncPath';

export type VaultForSync = Pick<
	Vault,
	'createBinary' | 'createFolder' | 'getAllFolders' | 'getFileByPath' | 'getFiles' | 'getFolderByPath'
	| 'modifyBinary' | 'process' | 'readBinary'
> & { adapter: Pick<DataAdapter, 'exists'> };

/** The notes and attachments of the vault. Obsidian does not list hidden files and folders, so `.obsidian/` is not here. */
export function createVaultFileSystem({ vault, fileManager }: {
	vault: VaultForSync;
	/** It moves to the trash that the user has chosen in the settings of Obsidian. */
	fileManager: Pick<FileManager, 'trashFile'>;
}): ClientFileSystem {
	/** Also `false` when the user changes the file during the reading. */
	async function hasContent(file: TFile, expected: Uint8Array): Promise<boolean> {
		const { mtime } = file.stat;
		const buffer = await vault.readBinary(file);
		const content = new Uint8Array(buffer);

		if (file.stat.mtime !== mtime || content.length !== expected.length) {
			return false;
		}

		return content.every((byte, index) => byte === expected[index]);
	}

	return {
		list: () => {
			const folders = vault.getAllFolders()
				.filter(({ path }) => isSyncedFolder(path))
				.map(({ path }): ClientEntry => ({ type: 'folder', path }));
			const files = vault.getFiles()
				.filter(({ path }) => isSyncedFile(path))
				.map(({ path, stat }): ClientEntry => ({
					type: 'file',
					path,
					createdAt: stat.ctime,
					modifiedAt: stat.mtime,
				}));

			return Promise.resolve([...folders, ...files]);
		},
		readFile: async (path) => {
			const file = vault.getFileByPath(path);

			if (file === null) {
				return null;
			}

			// Before the reading: if the file changes meanwhile, its new time differs from this one, and it is read again.
			const { ctime, mtime } = file.stat;
			const content = await vault.readBinary(file);

			return {
				content: new Uint8Array(content),
				createdAt: ctime,
				modifiedAt: mtime,
			};
		},
		writeFile: async (path, { replaced, file }) => {
			const content = new Uint8Array(file.content).buffer;
			const times = { ctime: file.createdAt, mtime: file.modifiedAt };

			if (replaced === null) {
				if (await vault.adapter.exists(path)) {
					return false;
				}

				await vault.createBinary(path, content, times);

				return true;
			}

			const localFile = vault.getFileByPath(path);

			if (localFile === null) {
				return false;
			}

			const replacedText = decodeMergeableText(path, replaced);
			const text = decodeMergeableText(path, file.content);

			if (replacedText !== null && text !== null) {
				let isReplaced = false;

				// Nothing can change the note between the comparison and the writing.
				await vault.process(localFile, (localText) => {
					isReplaced = localText === replacedText;

					return isReplaced ? text : localText;
				}, times);

				return isReplaced;
			}

			if (!await hasContent(localFile, replaced)) {
				return false;
			}

			await vault.modifyBinary(localFile, content, times);

			return true;
		},
		deleteFile: async (path, replaced) => {
			const file = vault.getFileByPath(path);

			if (file === null || !await hasContent(file, replaced)) {
				return false;
			}

			await fileManager.trashFile(file);

			// Obsidian shows a notice and keeps the file when the trash of the system does not work.
			return vault.getFileByPath(path) === null;
		},
		createFolder: async (path) => {
			if (await vault.adapter.exists(path)) {
				return false;
			}

			await vault.createFolder(path);

			return true;
		},
		deleteFolder: async (path) => {
			const folder = vault.getFolderByPath(path);

			// A hidden file, such as `.DS_Store`, is not one of the children and goes to the trash with the folder.
			if (folder === null || folder.children.length > 0) {
				return false;
			}

			await fileManager.trashFile(folder);

			return vault.getFolderByPath(path) === null;
		},
	};
}
