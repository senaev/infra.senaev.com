import { App, Notice, TFile } from 'obsidian';
import { dailyMetricValueQuality, type DailyMetric } from 'senaev-utils/src/obsidianDailyNotes/dailyMetrics';
import { dailyMetricQualityColor } from 'senaev-utils/src/obsidianDailyNotes/dailyMetricColor';
import { attachInternalLink } from '../dailyNote/internalLink';

const SELECTOR_CLASS = 'senaev-daily-metric';
const SELECTED_CLASS = 'is-selected';

/**
 * Renders the link to the note that defines `metric` and a button for each of its values. A click
 * writes the value to the metric property of `dailyNote`; a click on the selected value removes it.
 */
export function renderDailyMetricSelector(
	app: App,
	containerEl: HTMLElement,
	dailyNote: TFile,
	metric: DailyMetric,
	value: number | undefined,
): void {
	containerEl.empty();
	containerEl.addClass(SELECTOR_CLASS);

	const target = metric.notePath.replace(/\.md$/i, '');
	const link = containerEl.createEl('a', { cls: 'internal-link', text: target.slice(target.lastIndexOf('/') + 1) });
	attachInternalLink(app, link, target);

	const valuesEl = containerEl.createDiv({ cls: `${SELECTOR_CLASS}-values` });
	const values = Array.from({ length: metric.max - metric.min + 1 }, (_, index) => metric.min + index);
	const buttons = values.map((option) => {
		const button = valuesEl.createEl('button', { text: String(option) });
		// Dark red for the worst value, through yellow and green, to violet for the best; the CSS shows it on hover and selection.
		const color = dailyMetricQualityColor(dailyMetricValueQuality(metric, option));
		button.style.setProperty('--senaev-daily-metric-color', color.background);
		button.style.setProperty('--senaev-daily-metric-text', color.darkText ? 'black' : 'white');
		return button;
	});
	let selected = value;
	const markSelected = (): void => {
		buttons.forEach((button, index) => button.toggleClass(SELECTED_CLASS, values[index] === selected));
	};
	markSelected();

	buttons.forEach((button, index) => {
		const option = values[index];
		button.addEventListener('mousedown', (evt) => evt.preventDefault());
		button.addEventListener('click', (evt) => {
			evt.preventDefault();
			evt.stopPropagation();
			const previous = selected;
			const next = option === selected ? undefined : option;
			selected = next;
			markSelected();

			void app.fileManager.processFrontMatter(dailyNote, (frontmatter: Record<string, unknown>) => {
				if (next === undefined) {
					delete frontmatter[metric.property];
				} else {
					frontmatter[metric.property] = next;
				}
			}).catch((error: unknown) => {
				console.error('Could not save daily metric', metric.property, error);
				selected = previous;
				markSelected();
				new Notice(`Could not save ${metric.property}. See console for details.`);
			});
		});
	});
}
