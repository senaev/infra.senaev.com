import type { DataWriteOptions, TAbstractFile, TFile, TFolder } from 'obsidian';
import { getParentPath } from 'senaev-utils/src/files/getParentPath';
import type { VaultForSync } from './createVaultFileSystem';

/** Obsidian keeps one `TFile` for a file, and replaces its `stat` after each change. */
type MemoryFile = { content: Uint8Array; file: TFile };

export type MemoryVault = {
	vault: VaultForSync;
	fileManager: { trashFile: (file: TAbstractFile) => Promise<void> };
	/** The user writes a note. */
	edit: (file: { path: string; text: string; modifiedAt: number }) => void;
	addFolder: (path: string) => void;
	/** The text of each file, and `null` for a folder. */
	getContents: () => Record<string, string | null>;
	/** Runs once, after the next reading of a file, as if the user was faster than the sync. */
	runAfterNextRead: (action: () => void) => void;
	breakTrash: () => void;
};

/** A vault in memory that behaves as Obsidian 1.16 on a Mac: `Note.md` and `note.md` are the same file. */
export function createMemoryVault(): MemoryVault {
	/** `null` is a folder. */
	const items = new Map<string, MemoryFile | null>();
	let afterNextRead: (() => void) | null = null;
	let isTrashBroken = false;

	function exists(path: string): boolean {
		return [...items.keys()].some((other) => other.toLowerCase() === path.toLowerCase());
	}

	function toFile(path: string): TFile | null {
		return items.get(path)?.file ?? null;
	}

	function toFolder(path: string): TFolder | null {
		if (items.get(path) !== null) {
			return null;
		}

		const children = [...items.keys()].filter((other) => getParentPath(other) === path);

		return { path, children: children.map((child) => ({ path: child })) } as TFolder;
	}

	function save({ path, content, options: { ctime = 1, mtime = 1 } = {} }: {
		path: string;
		content: Uint8Array;
		options: DataWriteOptions | undefined;
	}): TFile {
		const file = toFile(path) ?? { path } as TFile;

		file.stat = { ctime, mtime, size: content.length };
		items.set(path, { content, file });

		return file;
	}

	function read({ path }: TFile): Uint8Array {
		const item = items.get(path);

		if (!item) {
			throw new Error(`There is no file ${path}`);
		}

		return item.content;
	}

	function assertFree(path: string): void {
		if (exists(path)) {
			throw new Error('File already exists.');
		}
	}

	return {
		vault: {
			adapter: { exists: (path) => Promise.resolve(exists(path)) },
			getFiles: () => [...items.keys()].flatMap((path) => toFile(path) ?? []),
			getAllFolders: () => [...items.keys()].flatMap((path) => toFolder(path) ?? []),
			getFileByPath: toFile,
			getFolderByPath: toFolder,
			readBinary: (file) => {
				const content = new Uint8Array(read(file));

				afterNextRead?.();
				afterNextRead = null;

				return Promise.resolve(content.buffer);
			},
			createBinary: (path, content, options) => {
				assertFree(path);

				return Promise.resolve(save({ path, content: new Uint8Array(content), options }));
			},
			modifyBinary: ({ path }, content, options) => {
				save({ path, content: new Uint8Array(content), options });

				return Promise.resolve();
			},
			process: (file, change, options) => {
				const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(read(file));
				const changedText = change(text);

				if (changedText !== text) {
					save({ path: file.path, content: new TextEncoder().encode(changedText), options });
				}

				return Promise.resolve(changedText);
			},
			createFolder: (path) => {
				assertFree(path);
				items.set(path, null);

				return Promise.resolve({ path } as TFolder);
			},
		},
		fileManager: {
			trashFile: ({ path }) => {
				if (!isTrashBroken) {
					items.delete(path);
				}

				return Promise.resolve();
			},
		},
		edit: ({ path, text, modifiedAt }) => {
			save({ path, content: new TextEncoder().encode(text), options: { mtime: modifiedAt } });
		},
		addFolder: (path) => {
			items.set(path, null);
		},
		getContents: () => Object.fromEntries([...items].map(([path, item]) => [
			path,
			item && new TextDecoder().decode(item.content),
		])),
		runAfterNextRead: (action) => {
			afterNextRead = action;
		},
		breakTrash: () => {
			isTrashBroken = true;
		},
	};
}
