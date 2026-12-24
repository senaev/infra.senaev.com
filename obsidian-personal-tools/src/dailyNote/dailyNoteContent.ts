import { App, TFile } from 'obsidian';
import { diaryScoresOfNote, readDiaryScoreValue, type DiaryScore } from 'senaev-utils/src/obsidianDailyNotes/diaryScores';
import {
	diaryChecksOfNote,
	type DiaryCheck,
	type DiaryCheckSection,
} from 'senaev-utils/src/obsidianDailyNotes/diaryChecks';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';
import { renderDailyHeaderWidget } from './dailyHeaderWidget';
import { renderDailyNoteDateHeading } from './dailyNoteDateHeading';
import { formatDailyNoteBasename } from './dailyNotePath';
import { renderMilestonesWidget } from './milestonesWidget';
import { renderDiaryScoreSelector } from '../diaryScores/diaryScoreSelector';
import { renderDiaryCheckList } from '../diaryChecks/diaryCheckList';
import type { DefinitionStore } from './definitionStore';

/** The definitions that the daily note widgets show. */
export interface DailyDefinitions {
	readonly scores: DefinitionStore<DiaryScore>;
	readonly checks: DefinitionStore<DiaryCheck>;
}

/** The daily note that the widgets are drawn for. */
export interface DailyNoteData {
	readonly file: TFile;
	readonly noteDate: Date;
	readonly frontmatter: Readonly<JsonObject> | undefined;
}

function renderChecks(
	app: App,
	containerEl: HTMLElement,
	note: DailyNoteData,
	definitions: DailyDefinitions,
	section: DiaryCheckSection,
): void {
	const habits = diaryChecksOfNote(definitions.checks.items, section, note.frontmatter);
	if (habits.length === 0) return;
	renderDiaryCheckList(app, containerEl.createDiv(), note.file, formatDailyNoteBasename(note.noteDate), habits, note.frontmatter);
}

/** Renders the header with morning tracking, reminders, and day tracking together. */
export function renderDailyNoteHeaderContent({ app, containerEl, note, definitions, reminders }: {
	app: App;
	containerEl: HTMLElement;
	note: DailyNoteData;
	definitions: DailyDefinitions;
	reminders: HTMLElement;
}): void {
	containerEl.empty();
	renderDailyNoteDateHeading(containerEl, note.noteDate);
	renderDailyHeaderWidget(app, containerEl.createDiv(), note.noteDate, definitions.checks.items);
	renderMilestonesWidget(app, containerEl.createDiv(), note.noteDate);
	renderChecks(app, containerEl, note, definitions, 'morning');
	containerEl.appendChild(reminders);
	renderChecks(app, containerEl, note, definitions, 'day');
}

/** Renders the bottom-of-note content: the evening habits, the diary score selectors, milestones, then nav row. */
export function renderDailyNoteFooterContent(
	app: App,
	containerEl: HTMLElement,
	note: DailyNoteData,
	definitions: DailyDefinitions,
): void {
	containerEl.empty();
	renderChecks(app, containerEl, note, definitions, 'evening');
	for (const metric of diaryScoresOfNote(definitions.scores.items, note.frontmatter)) {
		renderDiaryScoreSelector(app, containerEl.createDiv(), note.file, metric, readDiaryScoreValue(metric, note.frontmatter));
	}
	renderMilestonesWidget(app, containerEl.createDiv(), note.noteDate);
	renderDailyHeaderWidget(app, containerEl.createDiv(), note.noteDate, definitions.checks.items);
}
