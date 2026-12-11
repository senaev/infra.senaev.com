import { TFile, type Plugin } from 'obsidian';
import { hasDailyMetric, readDailyMetrics, type DailyMetric } from 'senaev-utils/src/obsidianDailyNotes/dailyMetrics';
import { readDefinitionNotes } from '../dailyNote/definitionNotes';

/** The daily metrics defined in the vault. `revision` changes whenever `metrics` does. */
export interface DailyMetricsStore {
	readonly metrics: readonly DailyMetric[];
	readonly revision: number;
}

/** Keeps the metric definitions of the vault up to date and calls `onChange` when they change. */
export function registerDailyMetricsStore(plugin: Plugin, onChange: () => void): DailyMetricsStore {
	const { app } = plugin;
	const store = { metrics: [] as readonly DailyMetric[], revision: 0 };
	let key = '[]';

	const recompute = (): void => {
		const metrics = readDailyMetrics(readDefinitionNotes(app, hasDailyMetric), (path, property) => {
			console.warn('Invalid daily metric', path, property);
		});
		const nextKey = JSON.stringify(metrics);
		if (nextKey === key) return;
		key = nextKey;
		store.metrics = metrics;
		store.revision++;
		onChange();
	};

	app.workspace.onLayoutReady(recompute);
	plugin.registerEvent(app.metadataCache.on('resolved', recompute));
	plugin.registerEvent(app.metadataCache.on('changed', (file, _data, cache) => {
		const defined = cache.frontmatter !== undefined && hasDailyMetric(cache.frontmatter);
		if (defined || store.metrics.some(({ notePath }) => notePath === file.path)) recompute();
	}));
	plugin.registerEvent(app.vault.on('delete', (file) => { if (file instanceof TFile) recompute(); }));
	plugin.registerEvent(app.vault.on('rename', (file) => { if (file instanceof TFile) recompute(); }));

	return store;
}
