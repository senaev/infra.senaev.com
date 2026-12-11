import { App, TFile, editorInfoField, parseYaml } from 'obsidian';
import { Decoration, DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import { EditorState, Extension, RangeSetBuilder, StateField } from '@codemirror/state';
import { getDailyNoteDate } from './dailyNotePath';
import { renderDailyNoteFooterContent, renderDailyNoteHeaderContent } from './dailyNoteContent';
import { readDailyMetricValue } from 'senaev-utils/src/obsidianDailyNotes/dailyMetrics';
import { stripFrontmatter } from 'senaev-utils/src/obsidianNotes/stripFrontmatter';
import type { DailyMetricsStore } from '../dailyMetrics/dailyMetricsStore';

const WIDGET_CLASS = 'senaev-daily-note-widget';

type WidgetPosition = 'header' | 'footer';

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

/** Block widget rendering the header or footer content for a given daily note date. */
class DailyNoteWidget extends WidgetType {
	private readonly metricsRevision: number;
	private readonly metricValues: string;

	constructor(
		private readonly app: App,
		private readonly file: TFile,
		private readonly noteDate: Date,
		private readonly position: WidgetPosition,
		private readonly metrics: DailyMetricsStore,
		private readonly frontmatter: Readonly<Record<string, unknown>> | undefined,
	) {
		super();
		this.metricsRevision = metrics.revision;
		this.metricValues = metrics.metrics.map((metric) => readDailyMetricValue(metric, frontmatter) ?? '').join();
	}

	override eq(other: DailyNoteWidget): boolean {
		return other.file.path === this.file.path &&
			other.noteDate.getTime() === this.noteDate.getTime() &&
			other.position === this.position &&
			other.metricsRevision === this.metricsRevision &&
			other.metricValues === this.metricValues;
	}

	override toDOM(): HTMLElement {
		const el = activeDocument.createElement('div');
		el.classList.add(WIDGET_CLASS);

		if (this.position === 'header') {
			renderDailyNoteHeaderContent(this.app, el, this.noteDate);
		} else {
			renderDailyNoteFooterContent(this.app, el, this.noteDate, this.file, this.metrics.metrics, this.frontmatter);
		}

		return el;
	}

	override ignoreEvent(): boolean {
		return true;
	}
}

/** Builds the (at most two) block decorations for the top/bottom widgets. */
function buildDecorations(state: EditorState, app: App, metrics: DailyMetricsStore): DecorationSet {
	const file = state.field(editorInfoField, false)?.file ?? null;
	const noteDate = getDailyNoteDate(file);

	if (!file || !noteDate) {
		return Decoration.none;
	}

	const builder = new RangeSetBuilder<Decoration>();
	const docLength = state.doc.length;
	const frontmatter = metrics.metrics.length === 0 ? undefined : readFrontmatter(state.doc.toString());

	builder.add(
		0,
		0,
		Decoration.widget({ widget: new DailyNoteWidget(app, file, noteDate, 'header', metrics, undefined), side: -1, block: true }),
	);
	builder.add(
		docLength,
		docLength,
		Decoration.widget({ widget: new DailyNoteWidget(app, file, noteDate, 'footer', metrics, frontmatter), side: 1, block: true }),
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
export function createDailyNoteEditorExtension(app: App, metrics: DailyMetricsStore): Extension {
	const field = StateField.define<DecorationSet>({
		create: (state) => buildDecorations(state, app, metrics),
		update: (_value, tr) => buildDecorations(tr.state, app, metrics),
		provide: (f) => EditorView.decorations.from(f),
	});

	return field;
}
