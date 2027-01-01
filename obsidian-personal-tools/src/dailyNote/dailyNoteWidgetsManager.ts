import { MarkdownView, type MarkdownRenderChild, type Plugin } from 'obsidian';
import { formatDailyNoteBasename, getDailyNoteDate } from './dailyNotePath';
import {
	renderDailyNoteFooterContent,
	renderDailyNoteHeaderContent,
	type DailyDefinitions,
} from './dailyNoteContent';
import { createDailyNoteEditorExtension } from './dailyNoteEditorExtension';
import { registerDefinitionStore } from './definitionStore';
import { hasDiaryScore, readDiaryScores } from 'senaev-utils/src/obsidianDailyNotes/diaryScores';
import { hasDiaryCheck, readDiaryChecks } from 'senaev-utils/src/obsidianDailyNotes/diaryChecks';
import { DIARY_TRACKING_DEFAULT_PERSON } from 'senaev-utils/src/obsidianDailyNotes/diaryTrackingSettings';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { createDailyReminderList } from '../reminders/createDailyReminderList';
import type { VaultRemindersIndex } from '../reminders/vaultRemindersIndex';
import { getEditorView } from '../utils/editorView';

const HEADER_CLASS = 'senaev-daily-note-header';
const FOOTER_CLASS = 'senaev-daily-note-footer';

interface ReadingViewWidgets {
	noteDate: DateString;
	header: HTMLElement;
	footer: HTMLElement;
	reminders: MarkdownRenderChild;
}

function removeReadingViewWidgets(plugin: Plugin, widgets: ReadingViewWidgets): void {
	plugin.removeChild(widgets.reminders);
	widgets.header.remove();
	widgets.footer.remove();
}

/** The Reading view widgets sit beside the rendered Markdown and survive section redraws. */
export function registerDailyNoteWidgets(plugin: Plugin, index: VaultRemindersIndex): DailyDefinitions {
	const readingWidgets = new Map<MarkdownView, ReadingViewWidgets>();
	const refresh = (): void => {
		const { app } = plugin;
		const refreshed = new Set<MarkdownView>();
		for (const { view } of app.workspace.getLeavesOfType('markdown')) {
			if (!(view instanceof MarkdownView)) continue;

			const container = view.previewMode?.containerEl;
			const { file } = view;
			const noteDate = getDailyNoteDate(file);
			if (!container || !file || !noteDate) continue;

			refreshed.add(view);
			const date = formatDailyNoteBasename(noteDate);
			let widgets = readingWidgets.get(view);
			if (widgets === undefined || widgets.noteDate !== date) {
				if (widgets !== undefined) removeReadingViewWidgets(plugin, widgets);

				widgets = {
					noteDate: date,
					header: container.createDiv({ cls: HEADER_CLASS }),
					footer: container.createDiv({ cls: FOOTER_CLASS }),
					reminders: plugin.addChild(createDailyReminderList({ app, index, noteDate: date, doc: container.doc })),
				};
				readingWidgets.set(view, widgets);
			}

			const note = { file, noteDate, frontmatter: app.metadataCache.getFileCache(file)?.frontmatter };
			container.prepend(widgets.header);
			renderDailyNoteHeaderContent({
				app,
				containerEl: widgets.header,
				note,
				definitions,
				reminders: widgets.reminders.containerEl,
			});

			container.appendChild(widgets.footer);
			renderDailyNoteFooterContent(app, widgets.footer, note, definitions);
		}

		for (const [view, widgets] of readingWidgets) {
			if (refreshed.has(view)) continue;

			removeReadingViewWidgets(plugin, widgets);
			readingWidgets.delete(view);
		}
	};
	const onDefinitionsChange = (): void => {
		refresh();
		for (const leaf of plugin.app.workspace.getLeavesOfType('markdown')) {
			// An empty transaction recomputes the editor widgets.
			if (leaf.view instanceof MarkdownView) getEditorView(leaf.view)?.dispatch({});
		}
	};
	// The daily note shows only the items of the default person; the items of other people are set in their chats.
	const readOwnScores: typeof readDiaryScores = (notes, onInvalid) => readDiaryScores(notes, onInvalid)
		.filter(({ person }) => person === DIARY_TRACKING_DEFAULT_PERSON);
	const readOwnChecks: typeof readDiaryChecks = (notes, onInvalid) => readDiaryChecks(notes, onInvalid)
		.filter(({ person }) => person === DIARY_TRACKING_DEFAULT_PERSON);
	const scores = registerDefinitionStore(plugin, 'diary score', hasDiaryScore, readOwnScores, onDefinitionsChange);
	const checks = registerDefinitionStore(plugin, 'diary check', hasDiaryCheck, readOwnChecks, onDefinitionsChange);
	const definitions: DailyDefinitions = { scores, checks };

	// Live Preview / Source mode: rendered via CodeMirror block widgets.
	plugin.registerEditorExtension(createDailyNoteEditorExtension({ plugin, definitions, index }));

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
		for (const widgets of readingWidgets.values()) removeReadingViewWidgets(plugin, widgets);
		readingWidgets.clear();
	});

	return definitions;
}
