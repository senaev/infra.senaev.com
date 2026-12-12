import { TFile, type Plugin } from 'obsidian';
import type { ReminderNote } from 'senaev-utils/src/obsidianDailyNotes/dailyReminders';
import { readDefinitionNotes } from './definitionNotes';

/**
 * Definitions that notes of the vault make, e.g. diary scores. `revision` changes whenever `items` does,
 * and whenever one of their notes is edited.
 */
export interface DefinitionStore<T> {
	readonly items: readonly T[];
	readonly revision: number;
}

/** A store with `recompute`, which reads the definitions again and calls `onChange` if they changed. */
export interface RegisteredDefinitionStore<T> extends DefinitionStore<T> {
	recompute(): void;
}

/**
 * Keeps the definitions of the vault up to date and calls `onChange` when they change.
 * `has` tells whether a note's frontmatter defines one; `read` validates them and reports the invalid ones.
 * The store starts empty and reads nothing by itself: the caller runs `recompute` once the layout is
 * ready. Running it here would call `onChange` right away when the plugin is enabled after the layout,
 * e.g. after an update, before the caller has stored this store.
 */
export function registerDefinitionStore<T extends { notePath: string }>(
	plugin: Plugin,
	name: string,
	has: (frontmatter: ReminderNote['frontmatter']) => boolean,
	read: (notes: readonly ReminderNote[], onInvalid: (path: string, property: string) => void) => T[],
	onChange: () => void,
): RegisteredDefinitionStore<T> {
	const { app } = plugin;
	const store = { items: [] as readonly T[], revision: 0 };
	let key = JSON.stringify([[], []]);

	const recompute = (): void => {
		const items = read(readDefinitionNotes(app, has), (path, property) => {
			console.warn(`Invalid ${name}`, path, property);
		});
		// The modification times too: widgets also show the text of a definition note (the descriptions of
		// a score), and an edit of that text leaves the frontmatter, and so the items, as they were.
		const modified = items.map(({ notePath }) => {
			const file = app.vault.getAbstractFileByPath(notePath);
			return file instanceof TFile ? file.stat.mtime : null;
		});
		const nextKey = JSON.stringify([items, modified]);
		if (nextKey === key) return;
		key = nextKey;
		store.items = items;
		store.revision++;
		onChange();
	};

	plugin.registerEvent(app.metadataCache.on('resolved', recompute));
	plugin.registerEvent(app.metadataCache.on('changed', (file, _data, cache) => {
		const defined = cache.frontmatter !== undefined && has(cache.frontmatter);
		if (defined || store.items.some(({ notePath }) => notePath === file.path)) recompute();
	}));
	plugin.registerEvent(app.vault.on('delete', (file) => { if (file instanceof TFile) recompute(); }));
	plugin.registerEvent(app.vault.on('rename', (file) => { if (file instanceof TFile) recompute(); }));

	return Object.assign(store, { recompute });
}
