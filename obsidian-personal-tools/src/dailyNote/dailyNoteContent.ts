import { App, TFile } from 'obsidian';
import { readDailyMetricValue, type DailyMetric } from 'senaev-utils/src/obsidianDailyNotes/dailyMetrics';
import { dailyHabitsOfNote, type DailyHabit } from 'senaev-utils/src/obsidianDailyNotes/dailyHabits';
import { renderDailyHeaderWidget } from './dailyHeaderWidget';
import { renderDailyNoteDateHeading } from './dailyNoteDateHeading';
import { renderMilestonesWidget } from './milestonesWidget';
import { renderDailyMetricSelector } from '../dailyMetrics/dailyMetricSelector';
import { renderDailyHabitList } from '../dailyHabits/dailyHabitList';
import type { DefinitionStore } from './definitionStore';

/** The definitions that the daily note widgets show. */
export interface DailyDefinitions {
	readonly metrics: DefinitionStore<DailyMetric>;
	readonly habits: DefinitionStore<DailyHabit>;
}

/** The daily note that the widgets are drawn for. */
export interface DailyNoteData {
	readonly file: TFile;
	readonly noteDate: Date;
	readonly frontmatter: Readonly<Record<string, unknown>> | undefined;
}

/** Renders the top-of-note content: date heading, nav row, milestones, then the morning habits. */
export function renderDailyNoteHeaderContent(
	app: App,
	containerEl: HTMLElement,
	note: DailyNoteData,
	definitions: DailyDefinitions,
): void {
	containerEl.empty();
	renderDailyNoteDateHeading(containerEl, note.noteDate);
	renderDailyHeaderWidget(app, containerEl.createDiv(), note.noteDate);
	renderMilestonesWidget(app, containerEl.createDiv(), note.noteDate);
	const morning = dailyHabitsOfNote(definitions.habits.items, 'morning', note.frontmatter);
	if (morning.length > 0) renderDailyHabitList(app, containerEl.createDiv(), note.file, morning, note.frontmatter);
}

/** Renders the bottom-of-note content: the evening habits, the daily metric selectors, milestones, then nav row. */
export function renderDailyNoteFooterContent(
	app: App,
	containerEl: HTMLElement,
	note: DailyNoteData,
	definitions: DailyDefinitions,
): void {
	containerEl.empty();
	const evening = dailyHabitsOfNote(definitions.habits.items, 'evening', note.frontmatter);
	if (evening.length > 0) renderDailyHabitList(app, containerEl.createDiv(), note.file, evening, note.frontmatter);
	for (const metric of definitions.metrics.items) {
		renderDailyMetricSelector(app, containerEl.createDiv(), note.file, metric, readDailyMetricValue(metric, note.frontmatter));
	}
	renderMilestonesWidget(app, containerEl.createDiv(), note.noteDate);
	renderDailyHeaderWidget(app, containerEl.createDiv(), note.noteDate);
}
