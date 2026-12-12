import { MarkdownView, Plugin } from 'obsidian';
import { getDailyNoteDate } from './dailyNotePath';
import {
	renderDailyNoteFooterContent,
	renderDailyNoteHeaderContent,
	type DailyDefinitions,
} from './dailyNoteContent';
import { createDailyNoteEditorExtension } from './dailyNoteEditorExtension';
import { registerDefinitionStore } from './definitionStore';
import { hasDailyMetric, readDailyMetrics } from 'senaev-utils/src/obsidianDailyNotes/dailyMetrics';
import { hasDailyHabit, readDailyHabits } from 'senaev-utils/src/obsidianDailyNotes/dailyHabits';
import { getEditorView } from '../utils/editorView';

const HEADER_CLASS = 'senaev-daily-note-header';
const FOOTER_CLASS = 'senaev-daily-note-footer';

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
	renderDailyNoteHeaderContent(view.app, header, note, definitions);

	const footer = existingFooter ?? containerEl.createDiv({ cls: FOOTER_CLASS });
	containerEl.appendChild(footer);
	renderDailyNoteFooterContent(view.app, footer, note, definitions);
}

/** Runs `updateReadingViewWidgets` for every currently open Markdown view. */
function refreshAllReadingViews(plugin: Plugin, definitions: DailyDefinitions): void {
	for (const leaf of plugin.app.workspace.getLeavesOfType('markdown')) {
		if (leaf.view instanceof MarkdownView) {
			updateReadingViewWidgets(leaf.view, definitions);
		}
	}
}

/**
 * Registers everything needed to show the daily-note header (nav row + milestones +
 * morning habits) and footer (evening habits + metrics + milestones + nav row) at the top and bottom of
 * daily notes, in both Reading view and Live Preview/Source mode, without
 * requiring any content to be present in the note itself.
 */
export function registerDailyNoteWidgets(plugin: Plugin): void {
	const refresh = (): void => refreshAllReadingViews(plugin, definitions);
	const onDefinitionsChange = (): void => {
		refresh();
		for (const leaf of plugin.app.workspace.getLeavesOfType('markdown')) {
			// An empty transaction recomputes the editor widgets.
			if (leaf.view instanceof MarkdownView) getEditorView(leaf.view)?.dispatch({});
		}
	};
	const definitions: DailyDefinitions = {
		metrics: registerDefinitionStore(plugin, 'daily metric', hasDailyMetric, readDailyMetrics, onDefinitionsChange),
		habits: registerDefinitionStore(plugin, 'daily habit', hasDailyHabit, readDailyHabits, onDefinitionsChange),
	};

	// Live Preview / Source mode: rendered via CodeMirror block widgets.
	plugin.registerEditorExtension(createDailyNoteEditorExtension(plugin.app, definitions));

	// Reading mode: rendered as DOM siblings of the rendered note content.
	plugin.app.workspace.onLayoutReady(refresh);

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
	});
}
