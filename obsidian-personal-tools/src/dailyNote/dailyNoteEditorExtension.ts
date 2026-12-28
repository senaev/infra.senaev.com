import { editorInfoField, parseYaml, type MarkdownRenderChild, type Plugin, type TFile } from 'obsidian';
import { Decoration, DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import { EditorState, Extension, RangeSetBuilder, StateField } from '@codemirror/state';
import { formatDailyNoteBasename, getDailyNoteDate } from './dailyNotePath';
import { keepTapsFromEditor } from './keepTapsFromEditor';
import { keepScrollOnWidgetWrites } from './frontmatterWriteWithoutScroll';
import {
	renderDailyNoteFooterContent,
	renderDailyNoteHeaderContent,
	type DailyDefinitions,
	type DailyNoteData,
} from './dailyNoteContent';
import { diaryScoresOfNote, readDiaryScoreValue } from 'senaev-utils/src/obsidianDailyNotes/diaryScores';
import { createDailyReminderList } from '../reminders/createDailyReminderList';
import type { VaultRemindersIndex } from '../reminders/vaultRemindersIndex';
import { readDiaryCheckValue } from 'senaev-utils/src/obsidianDailyNotes/diaryChecks';
import { stripFrontmatter } from 'senaev-utils/src/obsidianNotes/stripFrontmatter';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';

const WIDGET_CLASS = 'senaev-daily-note-widget';

type WidgetPosition = 'header' | 'footer';

interface WidgetContext {
	plugin: Plugin;
	definitions: DailyDefinitions;
	index: VaultRemindersIndex;
}

// The reminder list of each header element. A widget can take over the element of another one
// (`updateDOM`), so the list belongs to the element.
const editorReminders = new WeakMap<HTMLElement, MarkdownRenderChild>();

// The `place` of the widget that drew each element. CodeMirror before 6.40 passes no previous widget
// to `updateDOM`, so the element keeps it.
const elementPlaces = new WeakMap<HTMLElement, string>();

/** The frontmatter of the editor text, which is newer than the metadata cache while typing. */
function readFrontmatter(text: string): Readonly<JsonObject> | undefined {
	const { frontmatter } = stripFrontmatter(text);

	if (frontmatter === '') {
		return undefined;
	}

	try {
		const parsed: unknown = parseYaml(frontmatter);

		return parsed && typeof parsed === 'object' ? parsed as JsonObject : undefined;
	} catch {
		return undefined;
	}
}

/** What the widgets show of the definitions and the note, so a widget redraws only when it changes. */
function widgetKey(definitions: DailyDefinitions, frontmatter: Readonly<JsonObject> | undefined): string {
	return JSON.stringify([
		definitions.scores.revision,
		definitions.checks.revision,
		// A score or a habit draws only when the note has its property, so an empty value and a missing
		// one draw differently: keep them apart. `null` is not marked, `undefined` not in the note.
		definitions.scores.items.map((metric) => {
			const shown = diaryScoresOfNote([metric], frontmatter).length > 0;

			return shown ? readDiaryScoreValue(metric, frontmatter) ?? null : 'absent';
		}),
		definitions.checks.items.map((habit) => {
			const value = readDiaryCheckValue(habit, frontmatter);

			return value === undefined ? 'absent' : value;
		}),
	]);
}

/** Block widget rendering the header or footer content for a given daily note date. */
class DailyNoteWidget extends WidgetType {
	private readonly key: string;

	/** The note and the position of the widget, whatever it shows. */
	private readonly place: string;

	constructor(
		private readonly context: WidgetContext,
		private readonly note: DailyNoteData,
		private readonly position: WidgetPosition,
	) {
		super();
		this.key = widgetKey(context.definitions, note.frontmatter);
		this.place = JSON.stringify([note.file.path, note.noteDate.getTime(), position]);
	}

	override eq(other: DailyNoteWidget): boolean {
		return other.place === this.place && other.key === this.key;
	}

	override toDOM(view: EditorView): HTMLElement {
		const el = view.dom.doc.createElement('div');
		el.addClass(WIDGET_CLASS);
		keepTapsFromEditor(el);
		this.render(el);
		return el;
	}

	/**
	 * A new value redraws the existing element and keeps its reminder list. A new element would draw
	 * the reminders again, asynchronously, so the header would shrink and grow back and the note under
	 * it would jump.
	 */
	override updateDOM(dom: HTMLElement): boolean {
		if (elementPlaces.get(dom) !== this.place) return false;

		this.render(dom);
		return true;
	}

	private render(el: HTMLElement): void {
		const { plugin, definitions, index } = this.context;
		elementPlaces.set(el, this.place);

		if (this.position === 'footer') {
			renderDailyNoteFooterContent(plugin.app, el, this.note, definitions);
			return;
		}

		let reminders = editorReminders.get(el);
		if (reminders === undefined) {
			reminders = plugin.addChild(createDailyReminderList({
				app: plugin.app,
				index,
				noteDate: formatDailyNoteBasename(this.note.noteDate),
				doc: el.doc,
			}));
			editorReminders.set(el, reminders);
		}
		renderDailyNoteHeaderContent({
			app: plugin.app,
			containerEl: el,
			note: this.note,
			definitions,
			reminders: reminders.containerEl,
		});
	}

	override destroy(el: HTMLElement): void {
		const reminders = editorReminders.get(el);
		if (reminders === undefined) return;

		editorReminders.delete(el);
		this.context.plugin.removeChild(reminders);
	}

	override ignoreEvent(): boolean {
		return true;
	}
}

function buildDecorations(state: EditorState, context: WidgetContext): DecorationSet {
	const { definitions } = context;
	const file: TFile | null = state.field(editorInfoField, false)?.file ?? null;
	const noteDate = getDailyNoteDate(file);

	if (!file || !noteDate) {
		return Decoration.none;
	}

	const builder = new RangeSetBuilder<Decoration>();
	const docLength = state.doc.length;
	const needsText = definitions.scores.items.length > 0 || definitions.checks.items.length > 0;
	const text = needsText ? state.doc.toString() : '';
	const note: DailyNoteData = {
		file,
		noteDate,
		frontmatter: needsText ? readFrontmatter(text) : undefined,
	};

	builder.add(
		0,
		0,
		Decoration.widget({
			widget: new DailyNoteWidget(context, note, 'header'),
			side: -1,
			block: true,
		}),
	);
	builder.add(
		docLength,
		docLength,
		Decoration.widget({ widget: new DailyNoteWidget(context, note, 'footer'), side: 1, block: true }),
	);

	return builder.finish();
}

/**
 * Creates a CodeMirror 6 extension that shows the daily-note header/footer
 * widgets above and below the note content in Live Preview / Source mode,
 * for daily notes only.
 *
 * Block decorations must come from a `StateField` (CodeMirror throws
 * "Block decorations may not be specified via plugins" if provided by a
 * `ViewPlugin`), so the decoration set is recomputed on every state update.
 */
export function createDailyNoteEditorExtension(context: WidgetContext): Extension {
	const field = StateField.define<DecorationSet>({
		create: (state) => buildDecorations(state, context),
		update: (_value, tr) => buildDecorations(tr.state, context),
		provide: (f) => EditorView.decorations.from(f),
	});

	return [field, keepScrollOnWidgetWrites];
}
