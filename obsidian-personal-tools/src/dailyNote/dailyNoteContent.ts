import { App, TFile } from 'obsidian';
import { readDailyMetricValue, type DailyMetric } from 'senaev-utils/src/obsidianDailyNotes/dailyMetrics';
import { renderDailyHeaderWidget } from './dailyHeaderWidget';
import { renderDailyNoteDateHeading } from './dailyNoteDateHeading';
import { renderMilestonesWidget } from './milestonesWidget';
import { renderDailyMetricSelector } from '../dailyMetrics/dailyMetricSelector';

/** Renders the top-of-note content: date heading, nav row, then milestones. */
export function renderDailyNoteHeaderContent(app: App, containerEl: HTMLElement, noteDate: Date): void {
	containerEl.empty();
	renderDailyNoteDateHeading(containerEl, noteDate);
	renderDailyHeaderWidget(app, containerEl.createDiv(), noteDate);
	renderMilestonesWidget(app, containerEl.createDiv(), noteDate);
}

/** Renders the bottom-of-note content: the daily metric selectors, milestones, then nav row. */
export function renderDailyNoteFooterContent(
	app: App,
	containerEl: HTMLElement,
	noteDate: Date,
	file: TFile,
	metrics: readonly DailyMetric[],
	frontmatter: Readonly<Record<string, unknown>> | undefined,
): void {
	containerEl.empty();
	for (const metric of metrics) {
		renderDailyMetricSelector(app, containerEl.createDiv(), file, metric, readDailyMetricValue(metric, frontmatter));
	}
	renderMilestonesWidget(app, containerEl.createDiv(), noteDate);
	renderDailyHeaderWidget(app, containerEl.createDiv(), noteDate);
}
