import { App, TFile } from 'obsidian';
import { renderDailyHeaderWidget } from './dailyHeaderWidget';
import { renderDailyNoteDateHeading } from './dailyNoteDateHeading';
import { renderMilestonesWidget } from './milestonesWidget';
import { renderHowIFeelSelector } from '../howIFeel/howIFeelSelector';

/** Renders the top-of-note content: date heading, nav row, then milestones. */
export function renderDailyNoteHeaderContent(app: App, containerEl: HTMLElement, noteDate: Date): void {
	containerEl.empty();
	renderDailyNoteDateHeading(containerEl, noteDate);
	renderDailyHeaderWidget(app, containerEl.createDiv(), noteDate);
	renderMilestonesWidget(app, containerEl.createDiv(), noteDate);
}

/** Renders the bottom-of-note content: the how-I-feel selector, milestones, then nav row. */
export function renderDailyNoteFooterContent(
	app: App,
	containerEl: HTMLElement,
	noteDate: Date,
	file: TFile,
	howIFeelScore: number | undefined,
): void {
	containerEl.empty();
	renderHowIFeelSelector(app, containerEl.createDiv(), file, howIFeelScore);
	renderMilestonesWidget(app, containerEl.createDiv(), noteDate);
	renderDailyHeaderWidget(app, containerEl.createDiv(), noteDate);
}
