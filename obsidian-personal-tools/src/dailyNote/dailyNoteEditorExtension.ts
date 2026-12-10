import { App, TFile, editorInfoField, parseYaml } from 'obsidian';
import { Decoration, DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import { EditorState, Extension, RangeSetBuilder, StateField } from '@codemirror/state';
import { getDailyNoteDate } from './dailyNotePath';
import { renderDailyNoteFooterContent, renderDailyNoteHeaderContent } from './dailyNoteContent';
import { extractFrontmatterYaml, HOW_I_FEEL_PROPERTY, parseHowIFeelScore } from '../howIFeel/howIFeelScore';

const WIDGET_CLASS = 'senaev-daily-note-widget';

type WidgetPosition = 'header' | 'footer';

/** The score in the frontmatter of the editor text, which is newer than the metadata cache while typing. */
function readHowIFeelScore(text: string): number | undefined {
	const yaml = extractFrontmatterYaml(text);

	if (yaml === undefined) {
		return undefined;
	}

	try {
		const frontmatter: unknown = parseYaml(yaml);

		return frontmatter && typeof frontmatter === 'object'
			? parseHowIFeelScore((frontmatter as Record<string, unknown>)[HOW_I_FEEL_PROPERTY])
			: undefined;
	} catch {
		return undefined;
	}
}

/** Block widget rendering the header or footer content for a given daily note date. */
class DailyNoteWidget extends WidgetType {
	constructor(
		private readonly app: App,
		private readonly file: TFile,
		private readonly noteDate: Date,
		private readonly position: WidgetPosition,
		private readonly howIFeelScore: number | undefined,
	) {
		super();
	}

	override eq(other: DailyNoteWidget): boolean {
		return other.file.path === this.file.path &&
			other.noteDate.getTime() === this.noteDate.getTime() &&
			other.position === this.position &&
			other.howIFeelScore === this.howIFeelScore;
	}

	override toDOM(): HTMLElement {
		const el = activeDocument.createElement('div');
		el.classList.add(WIDGET_CLASS);

		if (this.position === 'header') {
			renderDailyNoteHeaderContent(this.app, el, this.noteDate);
		} else {
			renderDailyNoteFooterContent(this.app, el, this.noteDate, this.file, this.howIFeelScore);
		}

		return el;
	}

	override ignoreEvent(): boolean {
		return true;
	}
}

/** Builds the (at most two) block decorations for the top/bottom widgets. */
function buildDecorations(state: EditorState, app: App): DecorationSet {
	const file = state.field(editorInfoField, false)?.file ?? null;
	const noteDate = getDailyNoteDate(file);

	if (!file || !noteDate) {
		return Decoration.none;
	}

	const builder = new RangeSetBuilder<Decoration>();
	const docLength = state.doc.length;
	const score = readHowIFeelScore(state.doc.toString());

	builder.add(
		0,
		0,
		Decoration.widget({ widget: new DailyNoteWidget(app, file, noteDate, 'header', undefined), side: -1, block: true }),
	);
	builder.add(
		docLength,
		docLength,
		Decoration.widget({ widget: new DailyNoteWidget(app, file, noteDate, 'footer', score), side: 1, block: true }),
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
export function createDailyNoteEditorExtension(app: App): Extension {
	const field = StateField.define<DecorationSet>({
		create: (state) => buildDecorations(state, app),
		update: (_value, tr) => buildDecorations(tr.state, app),
		provide: (f) => EditorView.decorations.from(f),
	});

	return field;
}
