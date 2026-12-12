import { App, TFile } from 'obsidian';
import { readDailyMetricValue, type DailyMetric } from 'senaev-utils/src/obsidianDailyNotes/dailyMetrics';
import {
	dailyHabitsOfNote,
	type DailyHabit,
	type DailyHabitSection,
} from 'senaev-utils/src/obsidianDailyNotes/dailyHabits';
import { renderDailyHeaderWidget } from './dailyHeaderWidget';
import { renderDailyNoteDateHeading } from './dailyNoteDateHeading';
import { formatDailyNoteBasename } from './dailyNotePath';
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

/** Whether the note has habits of `section`. */
export function hasDailyHabitsOf(note: DailyNoteData, definitions: DailyDefinitions, section: DailyHabitSection): boolean {
	return dailyHabitsOfNote(definitions.habits.items, section, note.frontmatter).length > 0;
}

function renderHabits(
	app: App,
	containerEl: HTMLElement,
	note: DailyNoteData,
	definitions: DailyDefinitions,
	section: DailyHabitSection,
): void {
	const habits = dailyHabitsOfNote(definitions.habits.items, section, note.frontmatter);
	if (habits.length === 0) return;
	renderDailyHabitList(app, containerEl.createDiv(), note.file, formatDailyNoteBasename(note.noteDate), habits, note.frontmatter);
}

/**
 * Renders the top-of-note content: date heading, nav row, milestones, then the morning habits.
 * The day habits follow them when the note has no place for them in its body (`dayHabitsInHeader`).
 */
export function renderDailyNoteHeaderContent(
	app: App,
	containerEl: HTMLElement,
	note: DailyNoteData,
	definitions: DailyDefinitions,
	dayHabitsInHeader: boolean,
): void {
	containerEl.empty();
	renderDailyNoteDateHeading(containerEl, note.noteDate);
	renderDailyHeaderWidget(app, containerEl.createDiv(), note.noteDate);
	renderMilestonesWidget(app, containerEl.createDiv(), note.noteDate);
	renderHabits(app, containerEl, note, definitions, 'morning');
	if (dayHabitsInHeader) renderHabits(app, containerEl, note, definitions, 'day');
}

/** Renders the day habits, which the body of the note shows where the day reminders were. */
export function renderDailyNoteDayContent(
	app: App,
	containerEl: HTMLElement,
	note: DailyNoteData,
	definitions: DailyDefinitions,
): void {
	containerEl.empty();
	renderHabits(app, containerEl, note, definitions, 'day');
}

/** Renders the bottom-of-note content: the evening habits, the daily metric selectors, milestones, then nav row. */
export function renderDailyNoteFooterContent(
	app: App,
	containerEl: HTMLElement,
	note: DailyNoteData,
	definitions: DailyDefinitions,
): void {
	containerEl.empty();
	renderHabits(app, containerEl, note, definitions, 'evening');
	for (const metric of definitions.metrics.items) {
		renderDailyMetricSelector(app, containerEl.createDiv(), note.file, metric, readDailyMetricValue(metric, note.frontmatter));
	}
	renderMilestonesWidget(app, containerEl.createDiv(), note.noteDate);
	renderDailyHeaderWidget(app, containerEl.createDiv(), note.noteDate);
}
