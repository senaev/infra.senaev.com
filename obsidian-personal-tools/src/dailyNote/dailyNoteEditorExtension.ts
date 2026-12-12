import { App, TFile, editorInfoField, parseYaml } from 'obsidian';
import { Decoration, DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import { EditorState, Extension, RangeSetBuilder, StateField } from '@codemirror/state';
import { getDailyNoteDate } from './dailyNotePath';
import {
	hasDailyHabitsOf,
	renderDailyNoteDayContent,
	renderDailyNoteFooterContent,
	renderDailyNoteHeaderContent,
	type DailyDefinitions,
	type DailyNoteData,
} from './dailyNoteContent';
import { readDailyMetricValue } from 'senaev-utils/src/obsidianDailyNotes/dailyMetrics';
import { dailyNoteDayHabitsLine } from 'senaev-utils/src/obsidianDailyNotes/dailyNoteTemplate';
import { readDailyHabitValue } from 'senaev-utils/src/obsidianDailyNotes/dailyHabits';
import { stripFrontmatter } from 'senaev-utils/src/obsidianNotes/stripFrontmatter';

const WIDGET_CLASS = 'senaev-daily-note-widget';

/** `header-with-day` is the header of a note whose body has no place for the day habits. */
type WidgetPosition = 'header' | 'header-with-day' | 'day' | 'footer';

/** The frontmatter of the editor text, which is newer than the metadata cache while typing. */
function readFrontmatter(text: string): Readonly<Record<string, unknown>> | undefined {
	const { frontmatter } = stripFrontmatter(text);

	if (frontmatter === '') {
		return undefined;
	}

	try {
		const parsed: unknown = parseYaml(frontmatter);

		return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : undefined;
	} catch {
		return undefined;
	}
}

/** What the widgets show of the definitions and the note, so a widget redraws only when it changes. */
function widgetKey(definitions: DailyDefinitions, frontmatter: Readonly<Record<string, unknown>> | undefined): string {
	return JSON.stringify([
		definitions.metrics.revision,
		definitions.habits.revision,
		definitions.metrics.items.map((metric) => readDailyMetricValue(metric, frontmatter) ?? ''),
		// `null` (not marked) and `undefined` (not in the note) draw differently, so keep them apart.
		definitions.habits.items.map((habit) => {
			const value = readDailyHabitValue(habit, frontmatter);

			return value === undefined ? 'absent' : value;
		}),
	]);
}

/** Block widget rendering the header or footer content for a given daily note date. */
class DailyNoteWidget extends WidgetType {
	private readonly key: string;

	constructor(
		private readonly app: App,
		private readonly note: DailyNoteData,
		private readonly position: WidgetPosition,
		private readonly definitions: DailyDefinitions,
	) {
		super();
		this.key = widgetKey(definitions, note.frontmatter);
	}

	override eq(other: DailyNoteWidget): boolean {
		return other.note.file.path === this.note.file.path &&
			other.note.noteDate.getTime() === this.note.noteDate.getTime() &&
			other.position === this.position &&
			other.key === this.key;
	}

	override toDOM(): HTMLElement {
		const el = activeDocument.createElement('div');
		el.classList.add(WIDGET_CLASS);

		if (this.position === 'header' || this.position === 'header-with-day') {
			renderDailyNoteHeaderContent(this.app, el, this.note, this.definitions, this.position === 'header-with-day');
		} else if (this.position === 'day') {
			renderDailyNoteDayContent(this.app, el, this.note, this.definitions);
		} else {
			renderDailyNoteFooterContent(this.app, el, this.note, this.definitions);
		}

		return el;
	}

	override ignoreEvent(): boolean {
		return true;
	}
}

/** Builds the block decorations: the header, the day habits below the first `---` of the body, the footer. */
function buildDecorations(state: EditorState, app: App, definitions: DailyDefinitions): DecorationSet {
	const file: TFile | null = state.field(editorInfoField, false)?.file ?? null;
	const noteDate = getDailyNoteDate(file);

	if (!file || !noteDate) {
		return Decoration.none;
	}

	const builder = new RangeSetBuilder<Decoration>();
	const docLength = state.doc.length;
	const needsText = definitions.metrics.items.length > 0 || definitions.habits.items.length > 0;
	const text = needsText ? state.doc.toString() : '';
	const note: DailyNoteData = {
		file,
		noteDate,
		frontmatter: needsText ? readFrontmatter(text) : undefined,
	};
	const dayLine = hasDailyHabitsOf(note, definitions, 'day') ? dailyNoteDayHabitsLine(text) : null;

	builder.add(
		0,
		0,
		Decoration.widget({
			widget: new DailyNoteWidget(app, note, dayLine === null ? 'header-with-day' : 'header', definitions),
			side: -1,
			block: true,
		}),
	);
	if (dayLine !== null) {
		const { to } = state.doc.line(dayLine + 1);
		builder.add(
			to,
			to,
			Decoration.widget({ widget: new DailyNoteWidget(app, note, 'day', definitions), side: 1, block: true }),
		);
	}
	builder.add(
		docLength,
		docLength,
		Decoration.widget({ widget: new DailyNoteWidget(app, note, 'footer', definitions), side: 1, block: true }),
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
export function createDailyNoteEditorExtension(app: App, definitions: DailyDefinitions): Extension {
	const field = StateField.define<DecorationSet>({
		create: (state) => buildDecorations(state, app, definitions),
		update: (_value, tr) => buildDecorations(tr.state, app, definitions),
		provide: (f) => EditorView.decorations.from(f),
	});

	return field;
}
