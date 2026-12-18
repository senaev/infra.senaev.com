import { App, Plugin, editorInfoField } from 'obsidian';
import { Decoration, DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import { EditorState, Extension, RangeSetBuilder, StateField } from '@codemirror/state';
import { dailyDateFromPath, dailyNoteDayChecksLine } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { keepTapsFromEditor } from '../dailyNote/keepTapsFromEditor';
import { DailyReminderList } from './dailyReminderList';
import type { ReminderIndex } from './reminderIndex';

/** The language of the code blocks of the Tasks plugin, still in the daily notes made before. */
const TASKS_LANGUAGE = 'tasks';

interface ListContext {
	readonly app: App;
	readonly index: ReminderIndex;
}

/** Daily notes made with the Tasks plugin have a ```tasks``` block, which shows the list instead. */
function hasTasksBlock(text: string): boolean {
	return text.split('\n').some((line) => line.trimStart().startsWith(`\`\`\`${TASKS_LANGUAGE}`));
}

/** The 0-based line that the list goes above: the first `---` of the body of a note without a ```tasks``` block. */
function listLine(text: string): number | null {
	return hasTasksBlock(text) ? null : dailyNoteDayChecksLine(text);
}

/**
 * A ```tasks``` block shows the reminder list in a daily note and nothing in another note: the old
 * daily notes keep their list where it was, and the queries of other notes stop working.
 */
function registerTasksBlocks(plugin: Plugin, index: ReminderIndex): void {
	try {
		plugin.registerMarkdownCodeBlockProcessor(TASKS_LANGUAGE, (_source, el, ctx) => {
			const noteDate = dailyDateFromPath(ctx.sourcePath);
			if (noteDate !== null) ctx.addChild(new DailyReminderList({ app: plugin.app, index, containerEl: el.createDiv(), noteDate }));
		});
	} catch (error) {
		// While the Tasks plugin is enabled, it owns the ```tasks``` blocks.
		console.warn('senaev-personal-tools: cannot take over ```tasks``` blocks', error);
	}
}

/** Reading view: the list goes into the rendered section of the `---` line, above it. */
function registerReadingView(plugin: Plugin, index: ReminderIndex): void {
	plugin.registerMarkdownPostProcessor((el, ctx) => {
		const noteDate = dailyDateFromPath(ctx.sourcePath);
		const section = noteDate === null ? null : ctx.getSectionInfo(el);
		if (noteDate === null || !section) return;

		const line = listLine(section.text);
		if (line === null || line < section.lineStart || line > section.lineEnd) return;

		const listEl = createDiv();
		el.prepend(listEl);
		ctx.addChild(new DailyReminderList({ app: plugin.app, index, containerEl: listEl, noteDate }));
	});
}

class DailyReminderListWidget extends WidgetType {
	private list: DailyReminderList | null = null;

	constructor(
		private readonly context: ListContext,
		private readonly noteDate: DateString,
	) {
		super();
	}

	override eq(other: DailyReminderListWidget): boolean {
		return other.noteDate === this.noteDate;
	}

	override toDOM(): HTMLElement {
		const el = activeDocument.createElement('div');
		keepTapsFromEditor(el);
		this.list = new DailyReminderList({ ...this.context, containerEl: el, noteDate: this.noteDate });
		this.list.load();
		return el;
	}

	override destroy(): void {
		this.list?.unload();
		this.list = null;
	}

	override ignoreEvent(): boolean {
		return true;
	}
}

function buildDecorations(state: EditorState, context: ListContext): DecorationSet {
	const file = state.field(editorInfoField, false)?.file ?? null;
	const noteDate = file ? dailyDateFromPath(file.path) : null;
	const line = noteDate === null ? null : listLine(state.doc.toString());

	if (noteDate === null || line === null) return Decoration.none;

	const builder = new RangeSetBuilder<Decoration>();
	const { from } = state.doc.line(line + 1);
	builder.add(from, from, Decoration.widget({
		widget: new DailyReminderListWidget(context, noteDate),
		side: -1,
		block: true,
	}));
	return builder.finish();
}

/** Live Preview and Source mode: a block widget above the `---` line. Block widgets need a `StateField`. */
function createEditorExtension(context: ListContext): Extension {
	return StateField.define<DecorationSet>({
		create: (state) => buildDecorations(state, context),
		update: (value, tr) => tr.docChanged || tr.startState.field(editorInfoField, false) !== tr.state.field(editorInfoField, false)
			? buildDecorations(tr.state, context)
			: value.map(tr.changes),
		provide: (field) => EditorView.decorations.from(field),
	});
}

/**
 * Shows the reminder list of a daily note, which the Tasks plugin drew from the ```tasks``` block of
 * the daily note template: where that block is in the notes made with it, else above the first `---`
 * of the body, where the template had it.
 */
export function registerDailyReminderList(plugin: Plugin, index: ReminderIndex): void {
	registerTasksBlocks(plugin, index);
	registerReadingView(plugin, index);
	plugin.registerEditorExtension(createEditorExtension({ app: plugin.app, index }));
}
