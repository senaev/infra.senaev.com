import { editorInfoField, type App, type TFile } from 'obsidian';
import { EditorView, ViewPlugin } from '@codemirror/view';
import type { Extension } from '@codemirror/state';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';
import { QuietScrollNotes } from './quietScrollNotes';

const quietNotes = new QuietScrollNotes();

/**
 * `processFrontMatter` for a tap on a widget: the editor of the note stays where it is instead of
 * scrolling to the cursor when Obsidian reloads the note.
 */
export function processFrontMatterWithoutScroll({ app, file, change }: {
	app: App;
	file: TFile;
	change: (frontmatter: JsonObject) => void;
}): Promise<void> {
	return quietNotes.keepQuietDuring(file.path, () => app.fileManager.processFrontMatter(file, change));
}

function isQuiet(view: EditorView): boolean {
	const path = view.state.field(editorInfoField, false)?.file?.path;

	return path !== undefined && quietNotes.isQuiet(path);
}

/**
 * Keeps the scroll position of a note that a widget is writing to. Obsidian moves it to the cursor
 * when it reloads the note, and not through the scroll handlers of CodeMirror, so the editor scrolls
 * back to where it was before the write.
 */
const keepScrollPosition = ViewPlugin.fromClass(class {
	private kept: number;

	constructor(private readonly view: EditorView) {
		this.kept = view.scrollDOM.scrollTop;
		view.scrollDOM.addEventListener('scroll', this.onScroll);
	}

	private readonly onScroll = (): void => {
		const { scrollDOM } = this.view;
		if (!isQuiet(this.view)) {
			this.kept = scrollDOM.scrollTop;
			return;
		}

		if (scrollDOM.scrollTop !== this.kept) scrollDOM.scrollTop = this.kept;
	};

	destroy(): void {
		this.view.scrollDOM.removeEventListener('scroll', this.onScroll);
	}
});

/** Drops the scrolls of a note that a widget is writing to, by CodeMirror or by Obsidian. */
export const keepScrollOnWidgetWrites: Extension = [
	EditorView.scrollHandler.of((view) => isQuiet(view)),
	keepScrollPosition,
];
