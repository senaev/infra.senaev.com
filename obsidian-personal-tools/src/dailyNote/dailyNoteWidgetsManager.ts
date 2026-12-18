import { App, MarkdownView, Plugin, TFile } from 'obsidian';
import { getDailyNoteDate } from './dailyNotePath';
import {
	renderDailyNoteDayContent,
	renderDailyNoteFooterContent,
	renderDailyNoteHeaderContent,
	type DailyDefinitions,
} from './dailyNoteContent';
import { createDailyNoteEditorExtension } from './dailyNoteEditorExtension';
import { registerDefinitionStore } from './definitionStore';
import { hasDiaryScore, readDiaryScores } from 'senaev-utils/src/obsidianDailyNotes/diaryScores';
import { hasDiaryCheck, readDiaryChecks } from 'senaev-utils/src/obsidianDailyNotes/diaryChecks';
import { dailyNoteDayChecksLine } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { getEditorView } from '../utils/editorView';

const HEADER_CLASS = 'senaev-daily-note-header';
const FOOTER_CLASS = 'senaev-daily-note-footer';
const DAY_CLASS = 'senaev-daily-note-day';

/**
 * Injects/refreshes/removes the Reading-mode header & footer for a single
 * `MarkdownView`, based on whether it's currently showing a daily note.
 *
 * The widgets are attached directly to `view.previewMode.containerEl`
 * (rather than through a Markdown post-processor), so they exist as
 * siblings of the rendered note content and survive Obsidian re-rendering
 * that content whenever the file changes.
 */
function updateReadingViewWidgets(view: MarkdownView, definitions: DailyDefinitions): void {
	const containerEl = view.previewMode?.containerEl;
	if (!containerEl) {
		return;
	}

	const file = view.file;
	const noteDate = getDailyNoteDate(file);

	const existingHeader = containerEl.querySelector<HTMLElement>(`:scope > .${HEADER_CLASS}`);
	const existingFooter = containerEl.querySelector<HTMLElement>(`:scope > .${FOOTER_CLASS}`);

	if (!file || !noteDate) {
		existingHeader?.remove();
		existingFooter?.remove();
		return;
	}

	const note = { file, noteDate, frontmatter: view.app.metadataCache.getFileCache(file)?.frontmatter };

	const header = existingHeader ?? containerEl.createDiv({ cls: HEADER_CLASS });
	containerEl.prepend(header);
	renderDailyNoteHeaderContent(view.app, header, note, definitions, dailyNoteDayChecksLine(view.data) === null);

	const footer = existingFooter ?? containerEl.createDiv({ cls: FOOTER_CLASS });
	containerEl.appendChild(footer);
	renderDailyNoteFooterContent(view.app, footer, note, definitions);
}

/** The day habit blocks of Reading mode, with their daily note, to redraw when the values change. */
type DayBlocks = Map<HTMLElement, TFile>;

function renderDayBlock(app: App, el: HTMLElement, file: TFile, definitions: DailyDefinitions): void {
	const noteDate = getDailyNoteDate(file);
	if (!noteDate) return;
	const note = { file, noteDate, frontmatter: app.metadataCache.getFileCache(file)?.frontmatter };
	renderDailyNoteDayContent(app, el, note, definitions);
}

/**
 * Reading mode renders a note in sections and redraws only the changed ones, so the day habits go
 * into the section of the `---` line they follow, through a post-processor that runs again whenever
 * Obsidian redraws that section.
 */
function registerReadingViewDayHabits(plugin: Plugin, definitions: DailyDefinitions, blocks: DayBlocks): void {
	plugin.registerMarkdownPostProcessor((el, ctx) => {
		const file = plugin.app.vault.getAbstractFileByPath(ctx.sourcePath);
		if (!(file instanceof TFile) || !getDailyNoteDate(file)) return;

		const section = ctx.getSectionInfo(el);
		if (!section) return;

		const line = dailyNoteDayChecksLine(section.text);
		if (line === null || line < section.lineStart || line > section.lineEnd) return;

		const block = el.createDiv({ cls: DAY_CLASS });
		blocks.set(block, file);
		renderDayBlock(plugin.app, block, file, definitions);
	});
}

/** Runs `updateReadingViewWidgets` for every currently open Markdown view, and redraws the day habits. */
function refreshAllReadingViews(plugin: Plugin, definitions: DailyDefinitions, blocks: DayBlocks): void {
	for (const leaf of plugin.app.workspace.getLeavesOfType('markdown')) {
		if (leaf.view instanceof MarkdownView) {
			updateReadingViewWidgets(leaf.view, definitions);
		}
	}

	for (const [block, file] of blocks) {
		if (block.isConnected) {
			renderDayBlock(plugin.app, block, file, definitions);
		} else {
			blocks.delete(block);
		}
	}
}

/**
 * Registers everything needed to show the daily-note header (nav row + milestones +
 * morning habits) and footer (evening habits + metrics + milestones + nav row) at the top and bottom of
 * daily notes, and the day habits below the first `---` of the body, in both Reading view and Live
 * Preview/Source mode, without requiring any content to be present in the note itself.
 */
export function registerDailyNoteWidgets(plugin: Plugin): DailyDefinitions {
	const dayBlocks: DayBlocks = new Map();
	const refresh = (): void => refreshAllReadingViews(plugin, definitions, dayBlocks);
	const onDefinitionsChange = (): void => {
		refresh();
		for (const leaf of plugin.app.workspace.getLeavesOfType('markdown')) {
			// An empty transaction recomputes the editor widgets.
			if (leaf.view instanceof MarkdownView) getEditorView(leaf.view)?.dispatch({});
		}
	};
	const scores = registerDefinitionStore(plugin, 'diary score', hasDiaryScore, readDiaryScores, onDefinitionsChange);
	const checks = registerDefinitionStore(plugin, 'diary check', hasDiaryCheck, readDiaryChecks, onDefinitionsChange);
	const definitions: DailyDefinitions = { scores, checks };

	// Live Preview / Source mode: rendered via CodeMirror block widgets.
	plugin.registerEditorExtension(createDailyNoteEditorExtension(plugin.app, definitions));

	// Reading mode: rendered as DOM siblings of the rendered note content, and the day habits inside it.
	registerReadingViewDayHabits(plugin, definitions, dayBlocks);
	// Only now, with `definitions` set: when the plugin is enabled after the layout, as after an update,
	// onLayoutReady runs the callback at once, and a change of the definitions calls `refresh`.
	plugin.app.workspace.onLayoutReady(() => {
		scores.recompute();
		checks.recompute();
		refresh();
	});

	plugin.registerEvent(plugin.app.workspace.on('file-open', refresh));
	plugin.registerEvent(plugin.app.workspace.on('active-leaf-change', refresh));
	plugin.registerEvent(plugin.app.workspace.on('layout-change', refresh));

	// Other notes' frontmatter/reminders can change while a daily note stays
	// open, so keep Reading-mode widgets in sync too.
	plugin.registerEvent(plugin.app.metadataCache.on('changed', refresh));

	plugin.register(() => {
		for (const leaf of plugin.app.workspace.getLeavesOfType('markdown')) {
			if (!(leaf.view instanceof MarkdownView)) {
				continue;
			}

			leaf.view.previewMode?.containerEl
				.querySelectorAll(`:scope > .${HEADER_CLASS}, :scope > .${FOOTER_CLASS}`)
				.forEach((el) => el.remove());
		}
		dayBlocks.forEach((_file, block) => block.remove());
		dayBlocks.clear();
	});

	return definitions;
}
