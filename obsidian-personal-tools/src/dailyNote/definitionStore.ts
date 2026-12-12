import { TFile, type Plugin } from 'obsidian';
import type { ReminderNote } from 'senaev-utils/src/obsidianDailyNotes/dailyReminders';
import { readDefinitionNotes } from './definitionNotes';

/** Definitions that notes of the vault make, e.g. daily metrics. `revision` changes whenever `items` does. */
export interface DefinitionStore<T> {
	readonly items: readonly T[];
	readonly revision: number;
}

/**
 * Keeps the definitions of the vault up to date and calls `onChange` when they change.
 * `has` tells whether a note's frontmatter defines one; `read` validates them and reports the invalid ones.
 */
export function registerDefinitionStore<T extends { notePath: string }>(
	plugin: Plugin,
	name: string,
	has: (frontmatter: ReminderNote['frontmatter']) => boolean,
	read: (notes: readonly ReminderNote[], onInvalid: (path: string, property: string) => void) => T[],
	onChange: () => void,
): DefinitionStore<T> {
	const { app } = plugin;
	const store = { items: [] as readonly T[], revision: 0 };
	let key = '[]';

	const recompute = (): void => {
		const items = read(readDefinitionNotes(app, has), (path, property) => {
			console.warn(`Invalid ${name}`, path, property);
		});
		const nextKey = JSON.stringify(items);
		if (nextKey === key) return;
		key = nextKey;
		store.items = items;
		store.revision++;
		onChange();
	};

	app.workspace.onLayoutReady(recompute);
	plugin.registerEvent(app.metadataCache.on('resolved', recompute));
	plugin.registerEvent(app.metadataCache.on('changed', (file, _data, cache) => {
		const defined = cache.frontmatter !== undefined && has(cache.frontmatter);
		if (defined || store.items.some(({ notePath }) => notePath === file.path)) recompute();
	}));
	plugin.registerEvent(app.vault.on('delete', (file) => { if (file instanceof TFile) recompute(); }));
	plugin.registerEvent(app.vault.on('rename', (file) => { if (file instanceof TFile) recompute(); }));

	return store;
}
