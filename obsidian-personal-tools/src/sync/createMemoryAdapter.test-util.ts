import { getParentPath } from 'senaev-utils/src/files/getParentPath';
import type { SettingsAdapter } from './createSettingsFileSystem';

type MemoryItem = { content: Uint8Array; ctime: number; mtime: number };

/** The files of a device in memory, as the adapter of Obsidian gives them. */
export function createMemoryAdapter() {
	/** `null` is a folder. */
	const items = new Map<string, MemoryItem | null>();

	function getFile(path: string): MemoryItem {
		const item = items.get(path);

		if (!item) {
			throw new Error(`There is no file ${path}`);
		}

		return item;
	}

	function addFolder(path: string): void {
		if (path !== '' && !items.has(path)) {
			addFolder(getParentPath(path));
			items.set(path, null);
		}
	}

	const adapter: SettingsAdapter = {
		exists: (path) => Promise.resolve(items.has(path)),
		list: (path) => {
			const children = [...items].filter(([child]) => getParentPath(child) === path);

			return Promise.resolve({
				files: children.filter(([, item]) => item !== null).map(([child]) => child),
				folders: children.filter(([, item]) => item === null).map(([child]) => child),
			});
		},
		stat: (path) => {
			const item = items.get(path);

			if (item === undefined) {
				return Promise.resolve(null);
			}

			return Promise.resolve({
				type: item === null ? 'folder' : 'file',
				ctime: item?.ctime ?? 0,
				mtime: item?.mtime ?? 0,
				size: item?.content.length ?? 0,
			});
		},
		readBinary: (path) => Promise.resolve(new Uint8Array(getFile(path).content).buffer),
		writeBinary: (path, content, { ctime = 1, mtime = 1 } = {}) => {
			items.set(path, { content: new Uint8Array(content), ctime, mtime });

			return Promise.resolve();
		},
		mkdir: (path) => {
			items.set(path, null);

			return Promise.resolve();
		},
		trashLocal: (path) => {
			[...items.keys()]
				.filter((other) => other === path || other.startsWith(`${path}/`))
				.forEach((other) => items.delete(other));

			return Promise.resolve();
		},
	};

	return {
		adapter,
		/** Obsidian or a plugin writes a file. */
		edit: ({ path, text, modifiedAt }: { path: string; text: string; modifiedAt: number }) => {
			addFolder(getParentPath(path));
			items.set(path, { content: new TextEncoder().encode(text), ctime: 1, mtime: modifiedAt });
		},
		/** The text of each file, without the folders. */
		getTexts: () => Object.fromEntries([...items].flatMap(([path, item]) => item === null
			? []
			: [[path, new TextDecoder().decode(item.content)]])),
		hasPath: (path: string) => items.has(path),
	};
}
