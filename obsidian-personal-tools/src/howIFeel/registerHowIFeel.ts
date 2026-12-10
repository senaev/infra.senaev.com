import { App, Plugin, TFile, editorInfoField, parseYaml } from 'obsidian';
import { Decoration, DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import { EditorState, Extension, RangeSetBuilder, StateField } from '@codemirror/state';
import { getDailyNoteDate } from '../dailyNote/dailyNotePath';
import { findHowIFeelLine, HOW_I_FEEL_PROPERTY, parseHowIFeelScore } from './howIFeelScore';
import { HOW_I_FEEL_CLASS, renderHowIFeelSelector } from './howIFeelSelector';

/** The score in the frontmatter of the editor text, which is newer than the metadata cache while typing. */
function readScoreFromText(lines: readonly string[]): number | undefined {
	if (lines[0]?.trimEnd() !== '---') {
		return undefined;
	}

	const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === '---');

	if (end === -1) {
		return undefined;
	}

	try {
		const frontmatter: unknown = parseYaml(lines.slice(1, end).join('\n'));

		return frontmatter && typeof frontmatter === 'object'
			? parseHowIFeelScore((frontmatter as Record<string, unknown>)[HOW_I_FEEL_PROPERTY])
			: undefined;
	} catch {
		return undefined;
	}
}

class HowIFeelWidget extends WidgetType {
	constructor(
		private readonly app: App,
		private readonly file: TFile,
		private readonly score: number | undefined,
	) {
		super();
	}

	override eq(other: HowIFeelWidget): boolean {
		return other.file.path === this.file.path && other.score === this.score;
	}

	override toDOM(): HTMLElement {
		const el = activeDocument.createElement('div');
		renderHowIFeelSelector(this.app, el, this.file, this.score);

		return el;
	}

	override ignoreEvent(): boolean {
		return true;
	}
}

function buildDecorations(state: EditorState, app: App): DecorationSet {
	const file = state.field(editorInfoField, false)?.file ?? null;

	if (!file || !getDailyNoteDate(file)) {
		return Decoration.none;
	}

	const lines = state.doc.toString().split('\n');
	const lineIndex = findHowIFeelLine(lines);

	if (lineIndex === undefined) {
		return Decoration.none;
	}

	const position = state.doc.line(lineIndex + 1).to;
	const widget = new HowIFeelWidget(app, file, readScoreFromText(lines));
	const builder = new RangeSetBuilder<Decoration>();
	builder.add(position, position, Decoration.widget({ widget, side: 1, block: true }));

	return builder.finish();
}

function createEditorExtension(app: App): Extension {
	return StateField.define<DecorationSet>({
		create: (state) => buildDecorations(state, app),
		update: (value, tr) => (tr.docChanged ? buildDecorations(tr.state, app) : value),
		provide: (field) => EditorView.decorations.from(field),
	});
}

/**
 * Shows the `🩺 How I feel` score selector in daily notes, under the separator above the evening
 * reminders, in Live Preview, Source mode and Reading view. The score is the `how-i-feel` property.
 */
export function registerHowIFeel(plugin: Plugin): void {
	const { app } = plugin;
	plugin.registerEditorExtension(createEditorExtension(app));

	plugin.registerMarkdownPostProcessor((el, ctx) => {
		const file = app.vault.getAbstractFileByPath(ctx.sourcePath);

		if (!(file instanceof TFile) || !getDailyNoteDate(file)) {
			return;
		}

		const section = ctx.getSectionInfo(el);

		if (!section || findHowIFeelLine(section.text.split('\n')) !== section.lineEnd) {
			return;
		}

		if (el.querySelector(`.${HOW_I_FEEL_CLASS}`)) {
			return;
		}

		const score = parseHowIFeelScore(app.metadataCache.getFileCache(file)?.frontmatter?.[HOW_I_FEEL_PROPERTY]);
		renderHowIFeelSelector(app, el.createDiv(), file, score);
	});
}
